/**
 * core/builtinLessons.ts — Procedurally generated starter content.
 *
 * Everything is expressed with a tiny pattern DSL: one step per 16th note,
 * per pad, with optional accents. The generator bakes it into absolute
 * seconds so the engine treats built-ins and imported MIDI identically.
 * Pure TS — trivially portable.
 */
import { PAD_TO_GM_NOTE } from './gmDrumMap';
import type { Lesson, LessonEvent } from './types';

/** 'x' = normal hit, 'X' = accent, '.' = ghost, '-' = rest. 16 chars = 1 bar of 4/4. */
type Pattern = Record<string, string>;

interface PatternLessonSpec {
  id: string;
  title: string;
  bpm: number;
  bars: number;
  pattern: Pattern;
  timeSignature?: [number, number];
}

const VELOCITY: Record<string, number> = { x: 0.75, X: 1.0, '.': 0.35 };

function bakePattern(spec: PatternLessonSpec): Lesson {
  const [num, den] = spec.timeSignature ?? [4, 4];
  const stepsPerBar = num * (16 / den);
  const secPerStep = (60 / spec.bpm) * (4 / den) / 4; // a 16th note
  const events: LessonEvent[] = [];

  for (let bar = 0; bar < spec.bars; bar++) {
    for (const [padId, str] of Object.entries(spec.pattern)) {
      for (let step = 0; step < stepsPerBar; step++) {
        const ch = str[step % str.length];
        const vel = VELOCITY[ch];
        if (vel === undefined) continue;
        events.push({
          time: (bar * stepsPerBar + step) * secPerStep,
          midiNote: PAD_TO_GM_NOTE[padId] ?? 38,
          velocity: vel,
          padId,
        });
      }
    }
  }
  events.sort((a, b) => a.time - b.time);

  return {
    id: spec.id,
    title: spec.title,
    bpm: spec.bpm,
    timeSignature: spec.timeSignature ?? [4, 4],
    duration: spec.bars * stepsPerBar * secPerStep,
    events,
    source: 'builtin',
    meta: { noteCount: events.length },
  };
}

/**
 * Rudiment trainer: repeats a sticking pattern with a speed ramp — every
 * `rampBars` bars the subdivision density doubles feel by tightening spacing.
 * We model the ramp as tempo segments baked straight into seconds.
 */
function bakeRudiment(opts: {
  id: string;
  title: string;
  /** sticking on the snare: R/L rendered as accents alternating is enough for MVP */
  pattern: string; // per 16th: 'X' accent, 'x' tap, '-' rest
  startBpm: number;
  endBpm: number;
  bars: number;
}): Lesson {
  const events: LessonEvent[] = [];
  let t = 0;
  const stepsPerBar = 16;
  for (let bar = 0; bar < opts.bars; bar++) {
    const bpm = opts.startBpm + ((opts.endBpm - opts.startBpm) * bar) / Math.max(1, opts.bars - 1);
    const secPerStep = 60 / bpm / 4;
    for (let step = 0; step < stepsPerBar; step++) {
      const ch = opts.pattern[step % opts.pattern.length];
      const vel = VELOCITY[ch];
      if (vel !== undefined) {
        events.push({ time: t, midiNote: 38, velocity: vel, padId: 'snare' });
      }
      t += secPerStep;
    }
  }
  return {
    id: opts.id,
    title: opts.title,
    bpm: opts.startBpm,
    timeSignature: [4, 4],
    duration: t,
    events,
    source: 'builtin',
    meta: { noteCount: events.length, warning: `Speed ramps ${opts.startBpm}→${opts.endBpm} BPM` },
  };
}

export function buildBuiltinLessons(): Lesson[] {
  return [
    bakePattern({
      id: 'builtin-rock',
      title: 'Basic Rock Beat',
      bpm: 90,
      bars: 8,
      pattern: {
        hh:    'x-x-x-x-x-x-x-x-',
        snare: '----X-------X---',
        kick:  'X-------X-x-----',
      },
    }),
    bakePattern({
      id: 'builtin-funk',
      title: 'Funk Pocket',
      bpm: 96,
      bars: 8,
      pattern: {
        hh:    'x-x-x-x-x-x-x-x-',
        snare: '----X--.-.--X--.',
        kick:  'X--x--x---x-----',
      },
    }),
    bakePattern({
      id: 'builtin-disco',
      title: 'Four-on-the-Floor',
      bpm: 118,
      bars: 8,
      pattern: {
        'hh-open': '--x---x---x---x-',
        hh:        'x---x---x---x---',
        snare:     '----X-------X---',
        kick:      'X---X---X---X---',
      },
    }),
    bakePattern({
      id: 'builtin-metal',
      title: 'Metal Blast Beat',
      bpm: 140,
      bars: 8,
      pattern: {
        ride:  'x-x-x-x-x-x-x-x-',
        snare: '--X---X---X---X-',
        kick:  'X-X-X-X-X-X-X-X-',
        crash: 'X---------------',
      },
    }),
    bakeRudiment({
      id: 'rudiment-single',
      title: 'Rudiment: Single Stroke Roll',
      pattern: 'Xxxx',
      startBpm: 70,
      endBpm: 120,
      bars: 12,
    }),
    bakeRudiment({
      id: 'rudiment-double',
      title: 'Rudiment: Double Stroke Roll',
      pattern: 'XxxxXxxx',
      startBpm: 70,
      endBpm: 110,
      bars: 12,
    }),
    bakeRudiment({
      id: 'rudiment-paradiddle',
      title: 'Rudiment: Paradiddle',
      pattern: 'Xxxx' + 'xXxx', // RLRR LRLL — accents on the lead hand
      startBpm: 70,
      endBpm: 110,
      bars: 12,
    }),
    bakeRudiment({
      id: 'rudiment-flam',
      title: 'Rudiment: Flam Taps',
      // Flams approximated as accent + immediate grace pair for MVP
      pattern: 'X.x-X.x-',
      startBpm: 60,
      endBpm: 96,
      bars: 10,
    }),
  ];
}
