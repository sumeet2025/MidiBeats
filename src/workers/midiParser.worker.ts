/**
 * workers/midiParser.worker.ts — MIDI → Lesson conversion, OFF the main thread.
 *
 * Heavy parsing (tempo map, tick→second conversion, multi-track merge) runs
 * here so importing a 10 MB multi-track file can never freeze the UI.
 *
 * @tonejs/midi handles the hard parts correctly:
 *  • multiple tempo changes  → note.time is already in seconds
 *  • time-signature map      → exposed via header.timeSignatures
 *  • running status, SMF 0/1 → normalized tracks
 *
 * Drum extraction strategy:
 *  1. Prefer notes from tracks on channel 10 (index 9) or flagged percussion.
 *  2. If the file has NO drum channel at all, fall back to every note and
 *     attach a warning — users often download type-0 files where drums were
 *     merged onto another channel; better to let them play than refuse.
 */
import { Midi } from '@tonejs/midi';
import type { Lesson, LessonEvent } from '../core/types';

export interface ParseRequest {
  id: number;
  buffer: ArrayBuffer;
  fileName: string;
}

export interface ParseResponse {
  id: number;
  ok: boolean;
  lesson?: Lesson;
  error?: string;
}

self.onmessage = (msg: MessageEvent<ParseRequest>) => {
  const { id, buffer, fileName } = msg.data;
  try {
    const midi = new Midi(buffer);

    const drumEvents: LessonEvent[] = [];
    const allEvents: LessonEvent[] = [];
    const trackNames: string[] = [];

    for (const track of midi.tracks) {
      if (track.notes.length === 0) continue;
      if (track.name) trackNames.push(track.name);
      const isDrums = track.channel === 9 || track.instrument?.percussion === true;
      for (const n of track.notes) {
        const ev: LessonEvent = {
          time: n.time,
          midiNote: n.midi,
          velocity: n.velocity,
          duration: n.duration,
        };
        allEvents.push(ev);
        if (isDrums) drumEvents.push(ev);
      }
    }

    const usedFallback = drumEvents.length === 0 && allEvents.length > 0;
    const events = (usedFallback ? allEvents : drumEvents).sort((a, b) => a.time - b.time);

    if (events.length === 0) {
      throw new Error('No notes found in this MIDI file.');
    }

    const ts = midi.header.timeSignatures[0];
    const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 120);
    const title =
      midi.header.name?.trim() ||
      fileName.replace(/\.(midi?|smf)$/i, '').replace(/[-_]+/g, ' ').trim() ||
      'Imported song';

    const lesson: Lesson = {
      id: `midi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      bpm,
      timeSignature: ts ? [ts.timeSignature[0], ts.timeSignature[1]] : [4, 4],
      duration: Math.max(midi.duration, events[events.length - 1].time + 2),
      events,
      source: 'imported-midi',
      meta: {
        trackNames,
        tempoChanges: midi.header.tempos.length,
        noteCount: events.length,
        fileName,
        warning: usedFallback
          ? 'No channel-10 drum track found — imported all notes instead.'
          : undefined,
      },
    };

    const res: ParseResponse = { id, ok: true, lesson };
    (self as unknown as Worker).postMessage(res);
  } catch (e) {
    const res: ParseResponse = { id, ok: false, error: e instanceof Error ? e.message : String(e) };
    (self as unknown as Worker).postMessage(res);
  }
};
