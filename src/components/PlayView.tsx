/**
 * components/PlayView.tsx — The play screen.
 *
 * Layout:  HUD (score / combo / accuracy / progress)
 *          PixiJS visualizer (fills remaining space, pads included)
 *          Transport bar (play/pause/restart, speed, loop, metronome)
 *
 * All per-frame data stays inside the session + Pixi. React here only reacts
 * to human-speed events (judgments, state changes, control input).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PAD_BY_ID } from '../core/gmDrumMap';
import { useLessonEngine } from '../hooks/useLessonEngine';
import { useAppStore } from '../store/useAppStore';
import DrumVisualizer from './DrumVisualizer';
import { Button, Toggle } from './ui';

const JUDGMENT_STYLE: Record<string, string> = {
  PERFECT: 'text-[#7ce7ff] drop-shadow-[0_0_14px_#4cc2ff88]',
  GOOD: 'text-good',
  EARLY: 'text-warn',
  LATE: 'text-warn',
  MISS: 'text-bad',
};

// Manual tempo control: continuous 10%–200% in 5% steps (kids-friendly slow-down).
const RATE_MIN = 0.1;
const RATE_MAX = 2;
const RATE_STEP = 0.05;

function fmtTime(sec: number) {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** Small − / + stepper button used beside the speed & tempo sliders. */
function StepBtn({ dir, onClick, title }: { dir: '-' | '+'; onClick: () => void; title: string }) {
  return (
    <button
      className="h-6 w-6 shrink-0 cursor-pointer rounded border border-line bg-panel-2 font-mono text-sm leading-none text-ink-dim hover:border-accent hover:text-accent"
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      {dir === '-' ? '−' : '+'}
    </button>
  );
}

export default function PlayView() {
  const getLesson = useAppStore((s) => s.getLesson);
  const currentLessonId = useAppStore((s) => s.currentLessonId);
  const freePlay = useAppStore((s) => s.freePlay);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const lesson = useMemo(() => getLesson(currentLessonId), [getLesson, currentLessonId]);

  const engine = useLessonEngine(freePlay ? null : lesson);
  const {
    sessionRef, sessionVersion, state, score, combo, multiplier, accuracy,
    popup, rate, loop, start, pause, resume, restart, changeRate, applyLoop, clearLoop,
  } = engine;

  // Coarse progress readout (4 Hz — cheap, doesn't fight the game loop).
  const [time, setTime] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTime(sessionRef.current?.getTime() ?? 0), 250);
    return () => clearInterval(id);
  }, [sessionRef, sessionVersion]);

  // Loop selection UI (bar-quantized in/out points).
  const [loopIn, setLoopIn] = useState<number | null>(null);
  const barLen = (sessionRef.current?.beatDuration ?? 0.5) * (sessionRef.current?.beatsPerBar ?? 4);
  const snapBar = (t: number) => Math.max(0, Math.round(t / barLen) * barLen);

  const markLoop = () => {
    const t = sessionRef.current?.getTime() ?? 0;
    if (loopIn === null) {
      setLoopIn(snapBar(t));
    } else {
      const a = loopIn;
      const b = Math.max(snapBar(t), a + barLen);
      applyLoop(a, b);
      setLoopIn(null);
    }
  };

  /** Loop the entire track. `duration` already includes the post-last-note
   *  tail, and the session wraps before finish detection, so 0→duration is
   *  a clean whole-song loop. */
  const loopAll = () => {
    const d = sessionRef.current?.duration ?? 0;
    if (!Number.isFinite(d) || d <= 0) return;
    applyLoop(0, d);
    setLoopIn(null);
  };

  // Free-play tempo control.
  const [fpBpm, setFpBpm] = useState(100);
  useEffect(() => {
    sessionRef.current?.setFreePlayBpm(fpBpm);
  }, [fpBpm, sessionRef, sessionVersion]);

  // Weak-section drill: a pending loop set by the results screen is applied
  // to the freshly created session, then consumed.
  useEffect(() => {
    const pending = useAppStore.getState().pendingLoop;
    if (pending && !freePlay) {
      applyLoop(pending.start, pending.end);
      useAppStore.getState().setPendingLoop(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionVersion]);

  // Space bar is the kick in keyboard mode, so use Enter for transport.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      const s = sessionRef.current?.state;
      if (s === 'ready' || s === 'finished') start();
      else if (s === 'paused') resume();
      else pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [start, pause, resume, sessionRef]);

  const duration = lesson?.duration ?? 0;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ── HUD ── */}
      <div className="relative flex items-center gap-4 border-b border-line bg-panel/60 px-4 py-2">
        <div className="min-w-0">
          <div className="truncate font-display text-sm font-semibold">
            {freePlay ? 'Free Play' : lesson?.title ?? '—'}
          </div>
          <div className="text-[11px] text-ink-dim">
            {freePlay
              ? `${fpBpm} BPM metronome`
              : `${Math.round((lesson?.bpm ?? 0) * rate)} BPM${rate !== 1 ? ` (${Math.round(rate * 100)}%)` : ''} · ${fmtTime(time)} / ${fmtTime(duration)}`}
          </div>
        </div>

        <div className="flex-1" />

        {!freePlay && (
          <>
            <div className="text-right">
              <div className="font-display text-lg font-bold tabular-nums leading-tight">
                {score.toLocaleString()}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-dim">Score</div>
            </div>
            <div className="w-16 text-right">
              <div
                className={`font-display text-lg font-bold tabular-nums leading-tight ${
                  combo >= 10 ? 'text-accent' : ''
                }`}
              >
                {combo}
                <span className="ml-1 text-xs font-medium text-ink-dim">×{multiplier.toFixed(1)}</span>
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-dim">Combo</div>
            </div>
            <div className="w-14 text-right">
              <div className="font-display text-lg font-bold tabular-nums leading-tight">
                {accuracy.toFixed(0)}%
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-dim">Acc</div>
            </div>
          </>
        )}

        {/* judgment popup */}
        {popup && !freePlay && (
          <div
            key={popup.key}
            className={`dl-pop pointer-events-none absolute left-1/2 top-full z-10 mt-3 font-display text-2xl font-bold ${JUDGMENT_STYLE[popup.judgment] ?? ''}`}
          >
            {popup.judgment}
            {popup.judgment !== 'MISS' && (
              <span className="ml-2 align-middle text-xs font-medium text-ink-dim">
                {popup.deltaMs > 0 ? '+' : ''}
                {popup.deltaMs.toFixed(0)} ms · {PAD_BY_ID[popup.padId]?.label ?? popup.padId}
              </span>
            )}
          </div>
        )}

        {/* progress bar */}
        {!freePlay && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-line">
            <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
            {loop && duration > 0 && (
              <div
                className="absolute top-0 h-full bg-accent-2/60"
                style={{ left: `${(loop.start / duration) * 100}%`, width: `${((loop.end - loop.start) / duration) * 100}%` }}
              />
            )}
          </div>
        )}
      </div>

      {/* ── Visualizer ── */}
      <div className="relative min-h-0 flex-1">
        <DrumVisualizer
          sessionRef={sessionRef}
          sessionVersion={sessionVersion}
          layout={settings.layout}
          scrollSpeed={settings.scrollSpeed}
          noteSize={settings.noteSize}
          noteShape={settings.noteShape}
          laneWidth={settings.laneWidth}
          showLabels={settings.showNoteLabels}
          keyboardHints={settings.keyboardFallback}
          padColors={settings.padColors}
        />

        {/* Ready / paused overlay */}
        {(state === 'ready' || state === 'paused' || state === 'countIn') && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {state === 'countIn' ? (
              <div className="rounded-full bg-black/40 px-6 py-2 font-display text-lg font-semibold text-accent backdrop-blur-sm">
                Count-in…
              </div>
            ) : (
              <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl border border-line bg-panel/90 px-8 py-6 backdrop-blur">
                <Button variant="primary" className="!px-8 !py-3 !text-base" onClick={state === 'paused' ? resume : start}>
                  {state === 'paused' ? '▶ Resume' : '▶ Start'}
                </Button>
                <p className="text-xs text-ink-dim">
                  One-bar count-in · press <kbd className="rounded border border-line px-1">Enter</kbd> to
                  play/pause
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Transport bar ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-panel/70 px-4 py-2.5">
        {state === 'playing' || state === 'countIn' ? (
          <Button variant="primary" onClick={pause}>⏸ Pause</Button>
        ) : (
          <Button variant="primary" onClick={state === 'paused' ? resume : start}>▶ {state === 'paused' ? 'Resume' : 'Start'}</Button>
        )}
        <Button onClick={restart}>↺ Restart</Button>
        {!freePlay && state !== 'ready' && (
          <Button variant="ghost" onClick={() => sessionRef.current?.finishNow()}>Finish →</Button>
        )}

        <div className="mx-1 h-6 w-px bg-line" />

        {freePlay ? (
          <label className="flex items-center gap-2 text-sm text-ink-dim">
            Tempo
            <StepBtn dir="-" title="Slower (−5 BPM)" onClick={() => setFpBpm((b) => Math.max(40, b - 5))} />
            <input
              type="range" min={40} max={240} value={fpBpm}
              onChange={(e) => setFpBpm(Number(e.target.value))}
              className="w-40"
            />
            <StepBtn dir="+" title="Faster (+5 BPM)" onClick={() => setFpBpm((b) => Math.min(240, b + 5))} />
            <span className="w-16 font-mono text-xs text-ink">{fpBpm} BPM</span>
          </label>
        ) : (
          <>
            {/* Speed */}
            <label className="flex items-center gap-2 text-sm text-ink-dim">
              Speed
              <StepBtn
                dir="-"
                title={`Slower (−${RATE_STEP * 100}%)`}
                onClick={() => changeRate(Math.max(RATE_MIN, Math.round((rate - RATE_STEP) * 100) / 100))}
              />
              <input
                type="range" min={RATE_MIN} max={RATE_MAX} step={RATE_STEP}
                value={rate}
                onChange={(e) => changeRate(Number(e.target.value))}
                className="w-32"
              />
              <StepBtn
                dir="+"
                title={`Faster (+${RATE_STEP * 100}%)`}
                onClick={() => changeRate(Math.min(RATE_MAX, Math.round((rate + RATE_STEP) * 100) / 100))}
              />
              <button
                className="w-12 rounded font-mono text-xs text-ink hover:text-accent cursor-pointer"
                onClick={() => changeRate(1)}
                title="Reset to 100%"
              >
                {Math.round(rate * 100)}%
              </button>
            </label>

            <div className="mx-1 h-6 w-px bg-line" />

            {/* Loop */}
            {loop ? (
              <Button variant="outline" className="!border-accent-2 !text-[#c4b5fd]" onClick={() => { clearLoop(); setLoopIn(null); }}>
                ⟳ Loop {fmtTime(loop.start)}–{fmtTime(loop.end)} ✕
              </Button>
            ) : (
              <>
                <Button onClick={markLoop}>
                  {loopIn === null ? '⟳ Loop: set start' : `⟳ Loop from ${fmtTime(loopIn)} — set end`}
                </Button>
                <Button onClick={loopAll} title="Loop the entire track from start to finish">
                  ⟳ Loop all
                </Button>
              </>
            )}
          </>
        )}

        <div className="flex-1" />

        <label className="flex items-center gap-2 text-sm text-ink-dim">
          Metronome
          <Toggle checked={settings.metronomeOn} onChange={(v) => updateSettings({ metronomeOn: v })} label="Metronome" />
        </label>
        <label className="hidden items-center gap-2 text-sm text-ink-dim sm:flex">
          Layout
          <Button variant="ghost" className="!px-2" onClick={() => updateSettings({ layout: settings.layout === 'vertical' ? 'horizontal' : 'vertical' })}>
            {settings.layout === 'vertical' ? '⬇ Falling' : '➡ Lanes'}
          </Button>
        </label>
      </div>
    </div>
  );
}