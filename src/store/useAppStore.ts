/**
 * store/useAppStore.ts — Global app state (Zustand).
 *
 * Design rule: NOTHING on the hot path lives here. Per-frame data (song time,
 * note positions) flows through refs and the LessonSession object; the store
 * only holds coarse, human-speed state: current view, library, settings,
 * last results. This keeps React renders out of the game loop entirely.
 */
import { create } from 'zustand';
import { buildBuiltinLessons } from '../core/builtinLessons';
import type { Lesson, LessonProgress, LessonStats, Settings } from '../core/types';
import { audioEngine } from '../services/AudioEngine';
import {
  deleteLesson as dbDeleteLesson,
  loadLessons,
  loadProgress,
  loadSettings,
  saveLesson,
  saveProgress,
  saveSettings,
} from '../services/storage';

export type View = 'library' | 'play' | 'results';

interface AppState {
  view: View;
  settingsOpen: boolean;
  midiPanelOpen: boolean;

  builtinLessons: Lesson[];
  importedLessons: Lesson[];
  currentLessonId: string | null;
  /** null lesson id + view 'play' = free-play (metronome + pads only). */
  freePlay: boolean;

  settings: Settings;
  progress: Record<string, LessonProgress>;
  lastResults: {
    lessonId: string | null;
    stats: LessonStats;
    /** Worst-scoring ~8 s window, computed at finish for "Practice weak section". */
    weakSection: { start: number; end: number } | null;
  } | null;
  /** Loop applied to the next session created by PlayView (weak-section drill). */
  pendingLoop: { start: number; end: number } | null;

  // actions
  init: () => Promise<void>;
  setView: (v: View) => void;
  openSettings: (open: boolean) => void;
  openMidiPanel: (open: boolean) => void;
  startLesson: (lessonId: string) => void;
  startFreePlay: () => void;
  addImportedLesson: (l: Lesson) => Promise<void>;
  renameLesson: (id: string, title: string) => Promise<void>;
  removeLesson: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  recordResults: (lessonId: string | null, stats: LessonStats, weakSection?: { start: number; end: number } | null) => void;
  setPendingLoop: (loop: { start: number; end: number } | null) => void;
  getLesson: (id: string | null) => Lesson | null;
}

export const useAppStore = create<AppState>((set, get) => ({
  view: 'library',
  settingsOpen: false,
  midiPanelOpen: false,

  builtinLessons: buildBuiltinLessons(),
  importedLessons: [],
  currentLessonId: null,
  freePlay: false,

  settings: loadSettings(),
  progress: loadProgress(),
  lastResults: null,
  pendingLoop: null,

  init: async () => {
    const imported = await loadLessons();
    set({ importedLessons: imported });
    const { settings } = get();
    audioEngine.setMasterVolume(settings.masterVolume);
    audioEngine.setMetronomeVolume(settings.metronomeVolume);
  },

  setView: (v) => set({ view: v }),
  openSettings: (open) => set({ settingsOpen: open }),
  openMidiPanel: (open) => set({ midiPanelOpen: open }),

  startLesson: (lessonId) => set({ currentLessonId: lessonId, freePlay: false, view: 'play' }),
  startFreePlay: () => set({ currentLessonId: null, freePlay: true, view: 'play' }),

  addImportedLesson: async (l) => {
    await saveLesson(l);
    set((s) => ({ importedLessons: [...s.importedLessons.filter((x) => x.id !== l.id), l] }));
  },

  renameLesson: async (id, title) => {
    const lesson = get().importedLessons.find((l) => l.id === id);
    if (!lesson) return;
    const updated = { ...lesson, title };
    await saveLesson(updated);
    set((s) => ({ importedLessons: s.importedLessons.map((l) => (l.id === id ? updated : l)) }));
  },

  removeLesson: async (id) => {
    await dbDeleteLesson(id);
    set((s) => ({ importedLessons: s.importedLessons.filter((l) => l.id !== id) }));
  },

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    if (patch.windows) next.windows = { ...get().settings.windows, ...patch.windows };
    saveSettings(next);
    set({ settings: next });
    if (patch.masterVolume !== undefined) audioEngine.setMasterVolume(next.masterVolume);
    if (patch.metronomeVolume !== undefined) audioEngine.setMetronomeVolume(next.metronomeVolume);
  },

  recordResults: (lessonId, stats, weakSection = null) => {
    set({ lastResults: { lessonId, stats, weakSection }, view: 'results' });
    if (!lessonId) return;
    const progress = { ...get().progress };
    const prev: LessonProgress =
      progress[lessonId] ?? { plays: 0, bestScore: 0, bestAccuracy: 0, history: [], mastery: 'none' };
    const acc = stats.accuracy;
    const mastery: LessonProgress['mastery'] =
      acc >= 95 ? 'gold' : acc >= 85 ? 'silver' : acc >= 70 ? 'bronze' : prev.mastery;
    progress[lessonId] = {
      plays: prev.plays + 1,
      bestScore: Math.max(prev.bestScore, stats.score),
      bestAccuracy: Math.max(prev.bestAccuracy, acc),
      history: [...prev.history, { date: Date.now(), accuracy: acc, score: stats.score }].slice(-50),
      mastery:
        mastery === 'gold' || prev.mastery !== 'gold'
          ? mastery
          : prev.mastery, // never downgrade
    };
    saveProgress(progress);
    set({ progress });
  },

  setPendingLoop: (loop) => set({ pendingLoop: loop }),

  getLesson: (id) => {
    if (!id) return null;
    const { builtinLessons, importedLessons } = get();
    return builtinLessons.find((l) => l.id === id) ?? importedLessons.find((l) => l.id === id) ?? null;
  },
}));
