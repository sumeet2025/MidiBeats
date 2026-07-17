/**
 * hooks/useLessonEngine.ts — React glue around LessonSession.
 *
 * The hook creates one session per (lesson, attempt), wires it to:
 *  • midiService hits    → session.handleHit (audio already fired in the service)
 *  • audioEngine         → clock authority + metronome click scheduling
 *  • zustand store       → results recording on finish
 *
 * React only re-renders on human-speed events (hit results, state changes),
 * never per frame. The Pixi visualizer reads the session by reference.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LessonSession } from '../core/LessonSession';
import type { HitResult, Lesson, ResolvedEvent } from '../core/types';
import { audioEngine } from '../services/AudioEngine';
import { midiService } from '../services/MidiService';
import { useAppStore } from '../store/useAppStore';

export interface JudgmentPopup {
  key: number;
  judgment: string;
  deltaMs: number;
  padId: string;
}

export function useLessonEngine(lesson: Lesson | null) {
  const settings = useAppStore((s) => s.settings);
  const recordResults = useAppStore((s) => s.recordResults);

  const [attempt, setAttempt] = useState(0);
  const sessionRef = useRef<LessonSession | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);

  const [state, setState] = useState<'ready' | 'countIn' | 'playing' | 'paused' | 'finished'>('ready');
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [accuracy, setAccuracy] = useState(100);
  const [popup, setPopup] = useState<JudgmentPopup | null>(null);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState<{ start: number; end: number } | null>(null);
  const popupKey = useRef(0);

  // (Re)create the session when the lesson or attempt changes.
  useEffect(() => {
    const session = new LessonSession(lesson, useAppStore.getState().settings, {
      hostNow: () => audioEngine.now(),
      scheduleClick: (t, accent) =>
        audioEngine.scheduleClick(t, accent, useAppStore.getState().settings.metronomeSound),
      resolvePad: (note) => midiService.noteToPad(note),
    });
    sessionRef.current = session;
    setState('ready');
    setScore(0);
    setCombo(0);
    setMultiplier(1);
    setAccuracy(100);
    setPopup(null);
    setRate(1);
    setLoop(null);
    setSessionVersion((v) => v + 1);

    const offs = [
      session.on('state', (s) => setState(s)),
      session.on('hit', (r: HitResult) => {
        setScore((prev) => prev + r.points);
        setCombo(r.combo);
        setMultiplier(r.comboMultiplier);
        setAccuracy(session.scoring!.getStats().accuracy);
        setPopup({ key: ++popupKey.current, judgment: r.judgment, deltaMs: r.deltaMs, padId: r.event.padId });
      }),
      session.on('miss', (evts: ResolvedEvent[]) => {
        setCombo(0);
        setMultiplier(1);
        setAccuracy(session.scoring!.getStats().accuracy);
        const last = evts[evts.length - 1];
        setPopup({ key: ++popupKey.current, judgment: 'MISS', deltaMs: 0, padId: last.padId });
      }),
      session.on('finish', (stats) => {
        recordResults(lesson?.id ?? null, stats, session.scoring?.findWeakSection() ?? null);
      }),
      // hits during play (audio is triggered inside midiService already)
      midiService.onHit((hit) => {
        if (hit.padId) session.handleHit(hit.padId, hit.ctxTime);
      }),
    ];

    // The engine's own RAF loop: miss detection, metronome, loop wrap.
    let raf = 0;
    const tick = () => {
      session.update();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      offs.forEach((off) => off());
      session.pause();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id, attempt]);

  // Live-apply settings tweaks (timing windows, latency offset, metronome).
  useEffect(() => {
    sessionRef.current?.updateSettings(settings);
  }, [settings]);

  const start = useCallback(() => {
    audioEngine.ensureContext(); // user gesture unlocks audio
    sessionRef.current?.start(loop ? loop.start : 0);
  }, [loop]);

  const pause = useCallback(() => sessionRef.current?.pause(), []);
  const resume = useCallback(() => sessionRef.current?.resume(), []);
  const restart = useCallback(() => setAttempt((a) => a + 1), []);

  const changeRate = useCallback((r: number) => {
    sessionRef.current?.setRate(r);
    setRate(sessionRef.current?.getRate() ?? 1);
  }, []);

  const applyLoop = useCallback((start: number, end: number) => {
    sessionRef.current?.setLoop(start, end);
    setLoop(sessionRef.current?.loop ?? null);
  }, []);

  const clearLoop = useCallback(() => {
    sessionRef.current?.clearLoop();
    setLoop(null);
  }, []);

  return {
    sessionRef,
    sessionVersion,
    state,
    score,
    combo,
    multiplier,
    accuracy,
    popup,
    rate,
    loop,
    start,
    pause,
    resume,
    restart,
    changeRate,
    applyLoop,
    clearLoop,
  };
}
