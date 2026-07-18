/**
 * ─────────────────────────────────────────────────────────────────────────────
 * core/types.ts — Shared data model for the entire lesson engine.
 *
 * PORTABILITY NOTE (JUCE/C++):
 * Everything in src/core/ is PURE TypeScript: no DOM, no Web Audio, no React.
 * These interfaces map 1:1 onto plain C++ structs. Time is always expressed
 * in SECONDS from song start (double), velocities are normalized 0..1 (float),
 * MIDI notes are 0..127 (uint8). Keep it that way.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** A single expected note inside a lesson. */
export interface LessonEvent {
  /** Seconds from song start (tempo map already applied by the parser). */
  time: number;
  /** Original MIDI note number (mapping to a visual pad happens at runtime). */
  midiNote: number;
  /** Normalized velocity 0..1. */
  velocity: number;
  /** Optional sustain length in seconds (mostly irrelevant for drums). */
  duration?: number;
  /** Resolved at play time using the current mapping profile. */
  padId?: string;
}

export interface Lesson {
  id: string;
  title: string;
  /** Initial BPM (a full tempo map may exist; times are pre-baked to seconds). */
  bpm: number;
  timeSignature: [number, number];
  /** Total length in seconds. */
  duration: number;
  events: LessonEvent[];
  source: 'builtin' | 'imported-midi' | 'imported-json';
  /** Optional extra info shown in the library. */
  meta?: {
    trackNames?: string[];
    tempoChanges?: number;
    noteCount?: number;
    fileName?: string;
    warning?: string;
  };
}

/** Runtime copy of a LessonEvent with mutable play-state. Engine-internal. */
export interface ResolvedEvent extends LessonEvent {
  /** Stable index into the lesson's event list. */
  idx: number;
  padId: string;
  state: 'pending' | 'hit' | 'missed';
  /** Set when hit: signed offset in ms (negative = early). */
  deltaMs?: number;
  judgment?: Judgment;
}

export type Judgment = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISS';

/** Timing windows in milliseconds, all measured as |hit − expected|. */
export interface TimingWindows {
  /** |Δ| ≤ perfect → PERFECT */
  perfect: number;
  /** |Δ| ≤ good → GOOD */
  good: number;
  /** |Δ| ≤ ok → EARLY / LATE (sign of Δ decides which). Beyond → MISS. */
  ok: number;
}

export const DEFAULT_WINDOWS: TimingWindows = { perfect: 50, good: 100, ok: 150 };

/** Result of feeding one physical hit into the scoring engine. */
export interface HitResult {
  judgment: Judgment;
  /** Signed ms offset (negative = early), after latency compensation. */
  deltaMs: number;
  points: number;
  combo: number;
  comboMultiplier: number;
  event: ResolvedEvent;
}

export interface PadStats {
  padId: string;
  hits: number;
  misses: number;
  /** Mean signed offset in ms — tells the drummer "your hi-hat is 12 ms late". */
  meanDeltaMs: number;
  meanAbsDeltaMs: number;
}

export interface LessonStats {
  totalNotes: number;
  counts: Record<Judgment, number>;
  score: number;
  maxCombo: number;
  /** 0..100. PERFECT=1, GOOD=0.75, EARLY/LATE=0.4, MISS=0. */
  accuracy: number;
  strayHits: number;
  perPad: PadStats[];
}

/** A named mapping profile: physical MIDI note → visual pad (many-to-one). */
export interface MappingProfile {
  id: string;
  name: string;
  /** e.g. { 38: 'snare', 40: 'snare', 36: 'kick' } */
  noteToPad: Record<number, string>;
  createdAt: number;
  updatedAt: number;
}

/** The visual drum kit — fixed set of on-screen pads users map onto. */
export interface VisualPad {
  id: string;
  label: string;
  shortLabel: string;
  /** Hex color used everywhere: lanes, notes, pad glow, results. */
  color: string;
  kind: 'kick' | 'snare' | 'hihat' | 'tom' | 'cymbal';
  /** Default lane order, left → right. */
  order: number;
}

export type LayoutMode = 'vertical' | 'horizontal';

export interface Settings {
  windows: TimingWindows;
  /** Multiplier on scroll speed; 1 = default. Lower = notes closer together. */
  scrollSpeed: number;
  /** Multiplier on falling-note size; 1 = default. */
  noteSize: number;
  /** Visual shape of falling notes. */
  noteShape: 'pill' | 'box';
  /**
   * Max width (px) of a single lane in the vertical (falling) layout. On wide
   * screens the lane block is capped at laneWidth × laneCount and centered,
   * instead of stretching across the full canvas.
   */
  laneWidth: number;
  layout: LayoutMode;
  masterVolume: number;
  metronomeVolume: number;
  metronomeSound: 'click' | 'woodblock' | 'cowbell';
  metronomeOn: boolean;
  /** Measured audio output latency, subtracted from hit timestamps. */
  latencyOffsetMs: number;
  keyboardFallback: boolean;
  showNoteLabels: boolean;
  /**
   * Per-pad color overrides, `{ padId: '#rrggbb' }`. Any padId not listed
   * falls back to the baked-in default in `VISUAL_PADS`. Persisted alongside
   * the rest of Settings via the existing localStorage path.
   */
  padColors: Record<string, string>;
}

export const DEFAULT_SETTINGS: Settings = {
  windows: DEFAULT_WINDOWS,
  scrollSpeed: 1,
  noteSize: 1,
  noteShape: 'pill',
  laneWidth: 140,
  layout: 'vertical',
  masterVolume: 0.9,
  metronomeVolume: 0.7,
  metronomeSound: 'click',
  metronomeOn: true,
  latencyOffsetMs: 0,
  keyboardFallback: true,
  showNoteLabels: true,
  padColors: {},
};

/** Per-lesson progress persisted locally. */
export interface LessonProgress {
  plays: number;
  bestScore: number;
  bestAccuracy: number;
  history: { date: number; accuracy: number; score: number }[];
  mastery: 'none' | 'bronze' | 'silver' | 'gold';
}