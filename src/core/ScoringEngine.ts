/**
 * ─────────────────────────────────────────────────────────────────────────────
 * core/ScoringEngine.ts — Precise, fair hit matching + scoring.
 *
 * PURE TypeScript: no timers, no audio, no DOM. The host (web game loop today,
 * JUCE audio thread callback tomorrow) pushes two things in:
 *   • registerHit(padId, songTimeSec)  — a physical hit, already
 *     latency-compensated and expressed on the SONG timeline.
 *   • collectMisses(songTimeSec)       — called every frame with current time.
 *
 * Matching strategy:
 *   Events are kept sorted by time. On a hit we binary-search the first event
 *   inside [t − okWindow, t + okWindow], then linearly scan that (tiny) window
 *   for the closest PENDING event on the same pad. The matched event is marked
 *   'hit' so it can never be consumed twice. Complexity: O(log n + w).
 *
 * Timing windows (spec, configurable):
 *   |Δ| ≤ 50 ms  → PERFECT  (+100 pts, combo grows fast — 1.5× weight)
 *   |Δ| ≤ 100 ms → GOOD     (+70 pts,  combo grows      — 1.2× weight)
 *   |Δ| ≤ 150 ms → EARLY (Δ<0) / LATE (Δ>0)  (+30 pts, combo held)
 *   else         → MISS     (combo resets)
 *
 * NOTE on the original spec: it wrote `delta < 0 ? EARLY : LATE` *after*
 * Math.abs(), which can never be true. We keep the signed delta around for
 * exactly this reason — sign decides EARLY vs LATE, magnitude decides tier.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import type {
  HitResult,
  Judgment,
  LessonEvent,
  LessonStats,
  PadStats,
  ResolvedEvent,
  TimingWindows,
} from './types';

const BASE_POINTS: Record<Exclude<Judgment, 'MISS'>, number> = {
  PERFECT: 100,
  GOOD: 70,
  EARLY: 30,
  LATE: 30,
};

/** Combo weight per judgment — PERFECT climbs the multiplier 1.5× faster. */
const COMBO_WEIGHT: Record<Exclude<Judgment, 'MISS'>, number> = {
  PERFECT: 1.5,
  GOOD: 1.2,
  EARLY: 0,
  LATE: 0,
};

const ACCURACY_WEIGHT: Record<Judgment, number> = {
  PERFECT: 1,
  GOOD: 0.75,
  EARLY: 0.4,
  LATE: 0.4,
  MISS: 0,
};

export class ScoringEngine {
  /** Sorted by time. Shared (by reference) with the renderer for zero-copy reads. */
  readonly events: ResolvedEvent[];
  private windows: TimingWindows;

  private score = 0;
  private combo = 0;
  private comboWeighted = 0; // fractional combo "heat" that feeds the multiplier
  private maxCombo = 0;
  private strayHits = 0;
  /** Pointer for O(1) amortized miss detection (events before it are settled). */
  private missPtr = 0;

  constructor(
    events: LessonEvent[],
    resolvePad: (midiNote: number) => string | null,
    windows: TimingWindows,
  ) {
    this.windows = { ...windows };
    this.events = events
      .map((e, i) => ({
        ...e,
        idx: i,
        padId: e.padId ?? resolvePad(e.midiNote) ?? 'snare',
        state: 'pending' as const,
      }))
      .sort((a, b) => a.time - b.time)
      .map((e, i) => ({ ...e, idx: i }));
  }

  setWindows(w: TimingWindows) {
    this.windows = { ...w };
  }

  /** Current score multiplier derived from combo heat. Capped at 4×. */
  get comboMultiplier(): number {
    return Math.min(4, 1 + this.comboWeighted / 25);
  }

  get currentCombo(): number {
    return this.combo;
  }

  /**
   * Feed one physical hit. Returns a HitResult when it matched an expected
   * note, or null for a stray hit (free-styling is not punished with a MISS —
   * the expected note it didn't hit will be missed on its own).
   */
  registerHit(padId: string, songTimeSec: number): HitResult | null {
    const win = this.windows.ok / 1000;
    const lo = this.lowerBound(songTimeSec - win);

    let best: ResolvedEvent | null = null;
    let bestAbs = Infinity;
    for (let i = lo; i < this.events.length; i++) {
      const e = this.events[i];
      if (e.time > songTimeSec + win) break;
      if (e.state !== 'pending' || e.padId !== padId) continue;
      const abs = Math.abs(e.time - songTimeSec);
      if (abs < bestAbs) {
        bestAbs = abs;
        best = e;
      }
    }

    if (!best) {
      this.strayHits++;
      return null;
    }

    const deltaMs = (songTimeSec - best.time) * 1000; // negative = early
    const judgment = this.judge(deltaMs);
    const mult = this.comboMultiplier;
    const points = Math.round(BASE_POINTS[judgment] * mult);

    best.state = 'hit';
    best.deltaMs = deltaMs;
    best.judgment = judgment;

    this.score += points;
    if (judgment === 'PERFECT' || judgment === 'GOOD') {
      this.combo += 1;
      this.comboWeighted += COMBO_WEIGHT[judgment];
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
    // EARLY/LATE keep the combo alive but don't grow it.

    return { judgment, deltaMs, points, combo: this.combo, comboMultiplier: this.comboMultiplier, event: best };
  }

  /**
   * Advance the miss pointer: everything whose late-window has fully elapsed
   * and is still pending becomes a MISS. Returns newly missed events so the
   * host can render red Xs / reset the combo UI.
   */
  collectMisses(songTimeSec: number): ResolvedEvent[] {
    const lateEdge = this.windows.ok / 1000;
    const missed: ResolvedEvent[] = [];
    while (this.missPtr < this.events.length) {
      const e = this.events[this.missPtr];
      if (e.time + lateEdge > songTimeSec) break;
      if (e.state === 'pending') {
        e.state = 'missed';
        e.judgment = 'MISS';
        missed.push(e);
      }
      this.missPtr++;
    }
    if (missed.length > 0) {
      this.combo = 0;
      this.comboWeighted = 0;
    }
    return missed;
  }

  /** Reset every event (full restart). */
  reset() {
    for (const e of this.events) {
      e.state = 'pending';
      e.deltaMs = undefined;
      e.judgment = undefined;
    }
    this.score = 0;
    this.combo = 0;
    this.comboWeighted = 0;
    this.maxCombo = 0;
    this.strayHits = 0;
    this.missPtr = 0;
  }

  /** Reset only events inside [start, end) — used by loop practice mode. */
  resetRange(startSec: number, endSec: number) {
    for (const e of this.events) {
      if (e.time >= startSec && e.time < endSec) {
        e.state = 'pending';
        e.deltaMs = undefined;
        e.judgment = undefined;
      }
    }
    this.missPtr = this.lowerBound(startSec);
    this.combo = 0;
    this.comboWeighted = 0;
  }

  getStats(): LessonStats {
    const counts: Record<Judgment, number> = { PERFECT: 0, GOOD: 0, EARLY: 0, LATE: 0, MISS: 0 };
    const perPadAcc = new Map<string, { hits: number; misses: number; sum: number; sumAbs: number }>();
    let accSum = 0;
    let judged = 0;

    for (const e of this.events) {
      if (e.state === 'pending') continue;
      judged++;
      const j = e.judgment ?? 'MISS';
      counts[j]++;
      accSum += ACCURACY_WEIGHT[j];
      const p = perPadAcc.get(e.padId) ?? { hits: 0, misses: 0, sum: 0, sumAbs: 0 };
      if (e.state === 'hit') {
        p.hits++;
        p.sum += e.deltaMs ?? 0;
        p.sumAbs += Math.abs(e.deltaMs ?? 0);
      } else {
        p.misses++;
      }
      perPadAcc.set(e.padId, p);
    }

    const perPad: PadStats[] = [...perPadAcc.entries()].map(([padId, p]) => ({
      padId,
      hits: p.hits,
      misses: p.misses,
      meanDeltaMs: p.hits ? p.sum / p.hits : 0,
      meanAbsDeltaMs: p.hits ? p.sumAbs / p.hits : 0,
    }));

    return {
      totalNotes: this.events.length,
      counts,
      score: this.score,
      maxCombo: this.maxCombo,
      accuracy: judged ? (accSum / this.events.length) * 100 : 0,
      strayHits: this.strayHits,
      perPad,
    };
  }

  /**
   * Find the contiguous window (in seconds) with the worst accuracy —
   * powers the "Practice weak section" button on the results screen.
   */
  findWeakSection(windowSec = 8): { start: number; end: number } | null {
    if (this.events.length === 0) return null;
    const last = this.events[this.events.length - 1].time;
    let worst = { start: 0, end: Math.min(windowSec, last + 1), acc: Infinity };
    for (let start = 0; start <= last; start += windowSec / 2) {
      const end = start + windowSec;
      let sum = 0;
      let n = 0;
      for (const e of this.events) {
        if (e.time < start || e.time >= end) continue;
        n++;
        sum += ACCURACY_WEIGHT[e.judgment ?? 'MISS'];
      }
      if (n >= 2) {
        const acc = sum / n;
        if (acc < worst.acc) worst = { start, end, acc };
      }
    }
    return worst.acc === Infinity ? null : { start: worst.start, end: worst.end };
  }

  private judge(deltaMs: number): Exclude<Judgment, 'MISS'> {
    const abs = Math.abs(deltaMs);
    if (abs <= this.windows.perfect) return 'PERFECT';
    if (abs <= this.windows.good) return 'GOOD';
    return deltaMs < 0 ? 'EARLY' : 'LATE';
  }

  /** First index with events[i].time >= t. */
  private lowerBound(t: number): number {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.events[mid].time < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}
