<<<<<<< HEAD
# DrumLearning 🥁

Ultra-low-latency web app (installable PWA) for learning electronic drums with **any USB MIDI kit** — scrolling-note lessons, MIDI Learn pad mapping, precise timing feedback, and instant practice of any `.mid` file from the internet.

```bash
npm install
npm run dev      # http://localhost:5173  (Chrome/Edge for Web MIDI)
npm run build    # production PWA in dist/
```

No kit handy? The keyboard fallback is on by default: `Space` kick · `J` snare · `K`/`L` hi-hats · `F`/`D`/`S` toms · `U`/`I` cymbals. `Enter` toggles play/pause.

## Architecture

```
src/core/        PURE TypeScript — no DOM, no Web Audio, no React.
                 This is the future JUCE/C++ port surface.
  types.ts           Data model (times in seconds, velocity 0..1)
  ScoringEngine.ts   Binary-search hit matching, combo, per-pad stats,
                     findWeakSection() for the practice-loop drill
  TransportClock.ts  Rate-scalable song clock over an injected host clock
  LessonSession.ts   State machine: count-in → playing → finished,
                     look-ahead metronome scheduling, loop wrap, miss sweep
  builtinLessons.ts  Pattern-DSL baked beats + speed-ramp rudiments
  gmDrumMap.ts       Visual pads + General MIDI defaults

src/services/    Browser adapters around the core.
  AudioEngine.ts     Web Audio synthesis (kick/snare/hats/toms/cymbals),
                     metronome voices, CalibrationSession (median offset)
  MidiService.ts     Web MIDI I/O, hot-plug, MIDI Learn, named mapping
                     profiles (JSON import/export), keyboard fallback
  midiParser.ts      Main-thread bridge to the parse worker + URL import
  storage.ts         IndexedDB library (localStorage fallback)

src/workers/midiParser.worker.ts   @tonejs/midi → Lesson (tempo maps,
                                   ticks→seconds) off the main thread

src/components/  React UI (Library / Play / Results, Settings, MIDI panel)
  DrumVisualizer.tsx PixiJS v8 note highway + interactive kit pads
```

### Timing model (the important part)

* **`AudioContext.currentTime` is the single timing authority.** The transport clock, metronome scheduling, and scoring all live on it.
* **MIDI hits are scored on their driver-level timestamp.** `MIDIMessageEvent.timeStamp` is converted to the audio clock, so a busy render frame can delay the *callback* but never corrupts the *judged timing*.
* `requestAnimationFrame` renders only; the miss sweep and metronome look-ahead (150 ms) run in the same tick but do no timing-critical work.
* **Latency calibration** (Settings → Calibrate) measures your output chain (median of 8 taps against a click) and subtracts it from every hit, so Bluetooth headphones don't cost points.
* MIDI parsing runs in a **Web Worker** — a 10 MB multi-track file never freezes the UI.

### Scoring

`Δ = hit − expected` (ms, after latency compensation), defaults configurable in Settings:

| Window | Judgment | Points | Combo |
|---|---|---|---|
| \|Δ\| ≤ 50 | **PERFECT** | 100 × multiplier | grows (weight 1.5) |
| \|Δ\| ≤ 100 | **GOOD** | 70 × multiplier | grows (weight 1.2) |
| \|Δ\| ≤ 150 | **EARLY / LATE** (sign of Δ) | 30 | held |
| beyond | **MISS** | 0 | reset |

Multiplier = `min(4, 1 + weightedCombo/25)`. Stray hits (no note in range) are counted but not punished — flams and ghost-note experimentation shouldn't wreck a run.

> Note: the original spec checked `delta < 0` *after* `Math.abs(delta)`, which can never be true — the engine uses the signed delta for EARLY/LATE as clearly intended.

### Deliberate deviations from the spec

* **Tone.js is not on the hit path** (or in the bundle). Drum voices are synthesized with raw Web Audio nodes — no sample fetch, no scheduler layer, lowest possible trigger latency. Tone.js earns its place in v2 when audio-file import needs pitch-corrected time-stretch; today slow-down just scales the MIDI transport clock, which needs no pitch correction.
* **shadcn/ui is approximated** by a small in-house kit (`components/ui.tsx`) with the same API shape — fewer deps, exact palette control, mechanical to swap later.
* **Charts are hand-rolled SVG** (sparkline, judgment bar, early/late meters) instead of Recharts — the whole results screen costs ~0 KB of chart library.

### Future-proofing (also noted in code comments)

* **JUCE/C++ port:** `src/core/` compiles to plain structs + two classes; inject a host clock and a `resolvePad` function and it runs anywhere.
* **Cloud sync / shared lessons:** lessons already serialize to a stable JSON shape (`source: 'imported-json'` is a supported import format).
* **Audio import + beat detection:** slot a detector in front of the same `Lesson` interface; the whole engine downstream is format-agnostic.

# MidiBeats
Learn to play midi drum
00f118fdb30576755bff13743ae0e1bfed85f01c
