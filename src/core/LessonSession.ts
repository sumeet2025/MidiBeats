/**
 * ─────────────────────────────────────────────────────────────────────────────
 * core/LessonSession.ts — One playthrough of a lesson (or a free-play jam).
 *
 * OWNERSHIP
 *  • TransportClock (audio-clock authority, rate-aware)
 *  • ScoringEngine (pure matching + stats)
 *  • Metronome look-ahead scheduling (via an injected scheduler fn)
 *  • Count-in, loop-section practice, pause/resume, finish detection
 *
 * THREADING MODEL (web today / JUCE tomorrow)
 *  • update() is called every animation frame by the host. It only does cheap
 *    pointer walks: miss detection, metronome look-ahead, loop wrap. It never
 *    allocates on the steady-state path.
 *  • handleHit() is called straight from the MIDI callback with the hit's
 *    AUDIO-CLOCK timestamp — scoring is therefore immune to render jank.
 *  • Rendering reads state (events array, getTime()) directly; nothing is
 *    copied per frame.
 *
 * The only platform touchpoints are injected: `hostNow()` and
 * `scheduleClick()`. Swap those for JUCE equivalents and this file compiles
 * (conceptually) as C++.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { ScoringEngine } from './ScoringEngine';
import { TransportClock } from './TransportClock';
import type { HitResult, Lesson, LessonStats, ResolvedEvent, Settings } from './types';

export type SessionState = 'ready' | 'countIn' | 'playing' | 'paused' | 'finished';

export interface SessionEvents {
  hit: (r: HitResult) => void;
  stray: (padId: string) => void;
  miss: (events: ResolvedEvent[]) => void;
  state: (s: SessionState) => void;
  finish: (stats: LessonStats) => void;
  loop: () => void;
}

interface SessionDeps {
  hostNow: () => number;
  scheduleClick: (hostTime: number, accent: boolean) => void;
  resolvePad: (midiNote: number) => string | null;
}

const LOOKAHEAD_SEC = 0.15; // metronome scheduling horizon on the host clock
const END_TAIL_SEC = 1.2; // grace after the last second of the song

export class LessonSession {
  readonly lesson: Lesson | null;
  readonly scoring: ScoringEngine | null;
  readonly clock: TransportClock;

  state: SessionState = 'ready';
  loop: { start: number; end: number } | null = null;
  /** Free-play tempo (no lesson loaded). */
  freePlayBpm = 100;

  private deps: SessionDeps;
  private settings: Settings;
  private nextBeat = 0; // beat index for metronome scheduling
  private countInBeats: number;
  private listeners: { [K in keyof SessionEvents]: Set<SessionEvents[K]> } = {
    hit: new Set(),
    stray: new Set(),
    miss: new Set(),
    state: new Set(),
    finish: new Set(),
    loop: new Set(),
  };

  constructor(lesson: Lesson | null, settings: Settings, deps: SessionDeps) {
    this.lesson = lesson;
    this.settings = settings;
    this.deps = deps;
    this.clock = new TransportClock(deps.hostNow);
    this.countInBeats = lesson ? lesson.timeSignature[0] : 4;
    this.scoring = lesson
      ? new ScoringEngine(lesson.events, deps.resolvePad, settings.windows)
      : null;
  }

  on<K extends keyof SessionEvents>(event: K, cb: SessionEvents[K]): () => void {
    this.listeners[event].add(cb);
    return () => this.listeners[event].delete(cb);
  }

  private emit<K extends keyof SessionEvents>(event: K, ...args: Parameters<SessionEvents[K]>) {
    for (const cb of this.listeners[event]) (cb as (...a: unknown[]) => void)(...args);
  }

  /** Seconds per metronome beat at the *lesson* tempo (approximation for
   *  files with tempo maps — the notes themselves are always exact). */
  get beatDuration(): number {
    const bpm = this.lesson ? this.lesson.bpm : this.freePlayBpm;
    return 60 / bpm;
  }

  get beatsPerBar(): number {
    return this.lesson ? this.lesson.timeSignature[0] : 4;
  }

  get duration(): number {
    return this.lesson?.duration ?? Infinity;
  }

  getTime(): number {
    return this.clock.now();
  }

  // ── Transport ─────────────────────────────────────────────────────────────

  /** Start with a one-bar count-in (clicks at negative song time). */
  start(fromSec = 0) {
    const countIn = this.countInBeats * this.beatDuration;
    const startAt = Math.max(0, fromSec);
    this.clock.seek(startAt - countIn);
    this.nextBeat = Math.ceil((startAt - countIn) / this.beatDuration - 1e-6);
    this.clock.start(startAt - countIn);
    this.setState('countIn');
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'countIn') return;
    this.clock.pause();
    this.setState('paused');
  }

  resume() {
    if (this.state !== 'paused') return;
    // Re-enter through a fresh count-in so the drummer can find the beat again.
    this.start(Math.max(0, this.clock.now()));
  }

  restart() {
    this.scoring?.reset();
    this.start(this.loop ? this.loop.start : 0);
  }

  finishNow() {
    this.finish();
  }

  setRate(rate: number) {
    this.clock.setRate(rate);
  }

  getRate(): number {
    return this.clock.rate;
  }

  setLoop(start: number, end: number) {
    if (end - start < 0.5) return;
    this.loop = { start: Math.max(0, start), end };
  }

  clearLoop() {
    this.loop = null;
  }

  setFreePlayBpm(bpm: number) {
    this.freePlayBpm = Math.min(260, Math.max(30, bpm));
    // re-anchor beat pointer so the new tempo takes over cleanly
    this.nextBeat = Math.ceil(this.clock.now() / this.beatDuration - 1e-6);
  }

  updateSettings(s: Settings) {
    this.settings = s;
    this.scoring?.setWindows(s.windows);
  }

  // ── Hits ──────────────────────────────────────────────────────────────────

  /**
   * Feed a physical hit. `ctxTime` is the hit's timestamp on the audio clock.
   * Latency compensation: the calibrated output offset is subtracted so that
   * "what the drummer heard in time" scores as in time.
   */
  handleHit(padId: string, ctxTime: number): void {
    if (!this.scoring) return;
    if (this.state !== 'playing' && this.state !== 'countIn') return;
    const songTime = this.clock.hostToSong(ctxTime) - this.settings.latencyOffsetMs / 1000;
    if (songTime < -0.001) return; // count-in warm-up hits are free
    const result = this.scoring.registerHit(padId, songTime);
    if (result) this.emit('hit', result);
    else this.emit('stray', padId);
  }

  // ── Per-frame update (called from requestAnimationFrame) ─────────────────

  update(): void {
    if (this.state !== 'playing' && this.state !== 'countIn') return;
    const now = this.clock.now();

    // count-in → playing transition
    if (this.state === 'countIn' && now >= 0) this.setState('playing');

    // metronome look-ahead scheduling on the audio clock
    this.scheduleMetronome(now);

    // miss detection
    if (this.scoring) {
      const missed = this.scoring.collectMisses(now);
      if (missed.length > 0) this.emit('miss', missed);
    }

    // loop wrap
    if (this.loop && now >= this.loop.end) {
      this.scoring?.resetRange(this.loop.start, this.loop.end);
      this.clock.seek(this.loop.start);
      this.nextBeat = Math.ceil(this.loop.start / this.beatDuration - 1e-6);
      this.emit('loop');
      return;
    }

    // end of song
    if (this.lesson && now > this.duration + END_TAIL_SEC) this.finish();
  }

  private scheduleMetronome(now: number) {
    const horizon = now + LOOKAHEAD_SEC * this.clock.rate;
    const wantClicks =
      this.state === 'countIn' || this.settings.metronomeOn || this.lesson === null;
    while (this.nextBeat * this.beatDuration <= horizon) {
      const beatTime = this.nextBeat * this.beatDuration;
      if (beatTime >= now - 0.02 && (wantClicks || beatTime < 0)) {
        const idx = ((this.nextBeat % this.beatsPerBar) + this.beatsPerBar) % this.beatsPerBar;
        this.deps.scheduleClick(this.clock.songToHost(beatTime), idx === 0);
      }
      this.nextBeat++;
    }
  }

  private finish() {
    if (this.state === 'finished') return;
    this.clock.pause();
    this.setState('finished');
    if (this.scoring) this.emit('finish', this.scoring.getStats());
  }

  private setState(s: SessionState) {
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s);
  }
}
