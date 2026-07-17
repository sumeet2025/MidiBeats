/**
 * services/midiParser.ts — Main-thread bridge to the parser Web Worker.
 *
 * Also handles:
 *  • the simple JSON lesson format (future community sharing)
 *  • URL import with a graceful CORS story
 *
 * FORMAT ROADMAP: Guitar Pro (.gp/.gpx) is a zipped binary format that needs a
 * dedicated parser (e.g. alphaTab's importer). Planned for v2 — the import
 * pipeline below is already format-agnostic: anything that produces a Lesson
 * plugs straight in.
 */
import type { Lesson, LessonEvent } from '../core/types';
import type { ParseRequest, ParseResponse } from '../workers/midiParser.worker';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (l: Lesson) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../workers/midiParser.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (msg: MessageEvent<ParseResponse>) => {
      const { id, ok, lesson, error } = msg.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok && lesson) p.resolve(lesson);
      else p.reject(new Error(error ?? 'Unknown parse error'));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message));
      pending.clear();
    };
  }
  return worker;
}

/** Parse a .mid/.midi ArrayBuffer into a Lesson (runs in the worker). */
export function parseMidiBuffer(buffer: ArrayBuffer, fileName: string): Promise<Lesson> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const req: ParseRequest = { id, buffer, fileName };
    getWorker().postMessage(req, [buffer]); // transfer, don't copy
  });
}

/** Parse the simple JSON lesson format. Cheap enough for the main thread. */
export function parseJsonLesson(text: string, fileName: string): Lesson {
  const raw = JSON.parse(text) as Partial<Lesson>;
  if (!Array.isArray(raw.events)) throw new Error('JSON lesson must contain an "events" array.');
  const events: LessonEvent[] = raw.events
    .map((e) => ({
      time: Number(e.time),
      midiNote: Number(e.midiNote ?? 38),
      velocity: Math.min(1, Math.max(0, Number(e.velocity ?? 0.8))),
      duration: e.duration !== undefined ? Number(e.duration) : undefined,
      padId: typeof e.padId === 'string' ? e.padId : undefined,
    }))
    .filter((e) => Number.isFinite(e.time) && Number.isFinite(e.midiNote))
    .sort((a, b) => a.time - b.time);
  if (events.length === 0) throw new Error('JSON lesson contains no valid events.');
  return {
    id: `json-${Date.now().toString(36)}`,
    title: raw.title || fileName.replace(/\.json$/i, ''),
    bpm: Number(raw.bpm) || 120,
    timeSignature: (raw.timeSignature as [number, number]) ?? [4, 4],
    duration: Number(raw.duration) || events[events.length - 1].time + 2,
    events,
    source: 'imported-json',
    meta: { noteCount: events.length, fileName },
  };
}

/** Route a File to the right parser by extension. */
export async function importFile(file: File): Promise<Lesson> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.mid') || name.endsWith('.midi') || name.endsWith('.smf')) {
    return parseMidiBuffer(await file.arrayBuffer(), file.name);
  }
  if (name.endsWith('.json')) {
    return parseJsonLesson(await file.text(), file.name);
  }
  if (name.endsWith('.gp') || name.endsWith('.gpx') || name.endsWith('.gp5')) {
    throw new Error('Guitar Pro support arrives in v2 — export the drum track as MIDI for now.');
  }
  throw new Error(`Unsupported file type: ${file.name}. Use .mid, .midi or .json.`);
}

/**
 * Import from a URL. Many hosts block cross-origin requests — when that
 * happens we throw a friendly, actionable message (the UI shows it verbatim).
 */
export async function importFromUrl(url: string): Promise<Lesson> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(
      'That site blocks cross-origin downloads (CORS). Download the file in your browser, then drag it in here — takes 3 seconds.',
    );
  }
  if (!res.ok) throw new Error(`Download failed (${res.status} ${res.statusText}).`);
  const fileName = decodeURIComponent(url.split('/').pop()?.split('?')[0] || 'downloaded.mid');
  if (fileName.toLowerCase().endsWith('.json')) {
    return parseJsonLesson(await res.text(), fileName);
  }
  return parseMidiBuffer(await res.arrayBuffer(), fileName);
}
