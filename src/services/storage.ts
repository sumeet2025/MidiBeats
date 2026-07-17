/**
 * services/storage.ts — Persistence for imported lessons and progress.
 *
 * Imported lessons can be large (thousands of events), so they live in
 * IndexedDB. If IndexedDB is unavailable (rare: private browsing on old
 * Safari), we transparently fall back to localStorage with a size guard.
 * Settings/progress/mappings are small and stay in localStorage.
 */
import type { Lesson, LessonProgress, Settings } from '../core/types';
import { DEFAULT_SETTINGS } from '../core/types';

const DB_NAME = 'drumlearning';
const DB_VERSION = 1;
const LESSON_STORE = 'lessons';
const LS_LESSONS_KEY = 'dl.lessons.fallback.v1';
const LS_SETTINGS_KEY = 'dl.settings.v1';
const LS_PROGRESS_KEY = 'dl.progress.v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LESSON_STORE)) {
        db.createObjectStore(LESSON_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
}

export async function saveLesson(lesson: Lesson): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LESSON_STORE, 'readwrite');
      tx.objectStore(LESSON_STORE).put(lesson);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return;
  }
  // Fallback: localStorage with a soft 4 MB budget.
  const all = loadLessonsFromLS();
  const next = [...all.filter((l) => l.id !== lesson.id), lesson];
  const json = JSON.stringify(next);
  if (json.length > 4_000_000) throw new Error('Local storage is full — delete some imported songs.');
  localStorage.setItem(LS_LESSONS_KEY, json);
}

export async function deleteLesson(id: string): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LESSON_STORE, 'readwrite');
      tx.objectStore(LESSON_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return;
  }
  localStorage.setItem(
    LS_LESSONS_KEY,
    JSON.stringify(loadLessonsFromLS().filter((l) => l.id !== id)),
  );
}

export async function loadLessons(): Promise<Lesson[]> {
  const db = await openDb();
  if (db) {
    return new Promise((resolve) => {
      const tx = db.transaction(LESSON_STORE, 'readonly');
      const req = tx.objectStore(LESSON_STORE).getAll();
      req.onsuccess = () => resolve((req.result as Lesson[]) ?? []);
      req.onerror = () => resolve([]);
    });
  }
  return loadLessonsFromLS();
}

function loadLessonsFromLS(): Lesson[] {
  try {
    return JSON.parse(localStorage.getItem(LS_LESSONS_KEY) ?? '[]') as Lesson[];
  } catch {
    return [];
  }
}

// ── Settings & progress (small → localStorage) ──────────────────────────────

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(s));
}

export function loadProgress(): Record<string, LessonProgress> {
  try {
    return JSON.parse(localStorage.getItem(LS_PROGRESS_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function saveProgress(p: Record<string, LessonProgress>) {
  localStorage.setItem(LS_PROGRESS_KEY, JSON.stringify(p));
}
