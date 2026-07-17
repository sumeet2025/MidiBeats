/**
 * components/LibraryView.tsx — Lesson library + the "killer feature" import UX.
 *
 *  • Big "Import MIDI" button → file picker; whole page is also a drop target.
 *  • URL import with a friendly CORS explanation when a site blocks fetching.
 *  • Built-in beats & rudiments, imported songs with rename/delete/metadata.
 *  • Mastery badges + best accuracy from local progress.
 */
import React, { useCallback, useRef, useState } from 'react';
import type { Lesson, LessonProgress } from '../core/types';
import { importFile, importFromUrl } from '../services/midiParser';
import { useAppStore } from '../store/useAppStore';
import { Button, Card } from './ui';

const MASTERY_BADGE: Record<LessonProgress['mastery'], { icon: string; label: string } | null> = {
  none: null,
  bronze: { icon: '🥉', label: 'Bronze' },
  silver: { icon: '🥈', label: 'Silver' },
  gold: { icon: '🥇', label: 'Gold' },
};

function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function LessonCard({ lesson }: { lesson: Lesson }) {
  const startLesson = useAppStore((s) => s.startLesson);
  const renameLesson = useAppStore((s) => s.renameLesson);
  const removeLesson = useAppStore((s) => s.removeLesson);
  const progress = useAppStore((s) => s.progress[lesson.id]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(lesson.title);
  const imported = lesson.source !== 'builtin';
  const badge = progress ? MASTERY_BADGE[progress.mastery] : null;

  const commitRename = () => {
    setEditing(false);
    const t = title.trim();
    if (t && t !== lesson.title) void renameLesson(lesson.id, t);
    else setTitle(lesson.title);
  };

  return (
    <Card className="group flex flex-col gap-3 p-4 transition-colors hover:border-[#38445e]">
      <div className="flex items-start justify-between gap-2">
        {editing ? (
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => e.key === 'Enter' && commitRename()}
            className="w-full rounded-md border border-accent bg-panel-2 px-2 py-1 font-display text-[15px] font-semibold outline-none"
          />
        ) : (
          <h3 className="font-display text-[15px] font-semibold leading-snug">
            {lesson.title} {badge && <span title={`${badge.label} mastery`}>{badge.icon}</span>}
          </h3>
        )}
        {imported && !editing && (
          <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <Button variant="ghost" className="!px-2 !py-1" title="Rename" onClick={() => setEditing(true)}>
              ✎
            </Button>
            <Button
              variant="ghost"
              className="!px-2 !py-1 hover:!text-bad"
              title="Delete"
              onClick={() => void removeLesson(lesson.id)}
            >
              🗑
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-dim">
        <span>♩ {Math.round(lesson.bpm)} BPM</span>
        <span>
          {lesson.timeSignature[0]}/{lesson.timeSignature[1]}
        </span>
        <span>{fmtDuration(lesson.duration)}</span>
        <span>{lesson.meta?.noteCount ?? lesson.events.length} notes</span>
        {lesson.meta?.tempoChanges && lesson.meta.tempoChanges > 1 ? (
          <span>{lesson.meta.tempoChanges} tempo changes</span>
        ) : null}
      </div>

      {lesson.meta?.warning && (
        <p className="rounded-md bg-[#fbbf2412] px-2.5 py-1.5 text-xs text-warn">{lesson.meta.warning}</p>
      )}

      <div className="mt-auto flex items-center justify-between">
        <span className="text-xs text-ink-dim">
          {progress
            ? `Best ${progress.bestAccuracy.toFixed(0)}% · ${progress.plays} play${progress.plays === 1 ? '' : 's'}`
            : 'Not played yet'}
        </span>
        <Button variant="primary" onClick={() => startLesson(lesson.id)}>
          ▶ Play
        </Button>
      </div>
    </Card>
  );
}

export default function LibraryView() {
  const builtin = useAppStore((s) => s.builtinLessons);
  const imported = useAppStore((s) => s.importedLessons);
  const addImportedLesson = useAppStore((s) => s.addImportedLesson);
  const startLesson = useAppStore((s) => s.startLesson);
  const startFreePlay = useAppStore((s) => s.startFreePlay);
  const openMidiPanel = useAppStore((s) => s.openMidiPanel);

  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [justImported, setJustImported] = useState<Lesson | null>(null);

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      setError(null);
      setBusy(true);
      try {
        let last: Lesson | null = null;
        for (const file of Array.from(files)) {
          const lesson = await importFile(file);
          await addImportedLesson(lesson);
          last = lesson;
        }
        setJustImported(last);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [addImportedLesson],
  );

  const handleUrl = useCallback(async () => {
    if (!url.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const lesson = await importFromUrl(url.trim());
      await addImportedLesson(lesson);
      setJustImported(lesson);
      setUrl('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [url, addImportedLesson]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
  };

  const beats = builtin.filter((l) => !l.id.startsWith('rudiment'));
  const rudiments = builtin.filter((l) => l.id.startsWith('rudiment'));

  return (
    <div
      className="mx-auto w-full max-w-6xl flex-1 overflow-y-auto px-4 py-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      {/* ── Hero / import zone ── */}
      <section
        className={`relative mb-8 overflow-hidden rounded-2xl border p-6 sm:p-8 transition-colors ${
          dragOver ? 'border-accent bg-[#4cc2ff0d]' : 'border-line bg-panel'
        }`}
      >
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-25"
          style={{ background: 'radial-gradient(circle, #4cc2ff55, transparent 70%)' }}
        />
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          Practice any drum MIDI, instantly.
        </h1>
        <p className="mt-2 max-w-xl text-sm text-ink-dim">
          Drop a <code className="text-ink">.mid</code> file anywhere on this page — tempo maps, time
          signatures and drum tracks are parsed in a background worker and ready to play in seconds.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="primary" className="!px-5 !py-2.5 text-[15px]" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? 'Importing…' : '⬆ Import MIDI'}
          </Button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            accept=".mid,.midi,.smf,.json,.gp,.gpx"
            onChange={(e) => {
              if (e.target.files?.length) void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="flex min-w-0 flex-1 basis-72 items-center gap-2">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleUrl()}
              placeholder="…or paste a URL to a .mid file"
              className="min-w-0 flex-1 rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-sm outline-none placeholder:text-ink-dim/60 focus:border-accent"
            />
            <Button disabled={busy || !url.trim()} onClick={() => void handleUrl()}>
              Fetch
            </Button>
          </div>
        </div>

        <p className="mt-3 text-xs text-ink-dim">
          If a site blocks CORS, just download the file and import it locally — takes 3 seconds.
        </p>

        {error && (
          <p className="mt-3 rounded-lg border border-[#5b2530] bg-[#f8717110] px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
        {justImported && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-[#1d4a3a] bg-[#34d39910] px-3 py-2 text-sm">
            <span>
              Imported <strong>{justImported.title}</strong> — {justImported.events.length} notes,{' '}
              {Math.round(justImported.bpm)} BPM.
            </span>
            <Button variant="primary" onClick={() => startLesson(justImported.id)}>
              ▶ Start Lesson
            </Button>
            <Button variant="ghost" onClick={() => setJustImported(null)}>
              Keep in library
            </Button>
          </div>
        )}
      </section>

      {/* ── Onboarding strip ── */}
      <section className="mb-8 grid gap-3 sm:grid-cols-3">
        {[
          { n: 1, title: 'Connect your kit', body: 'Plug your e-drums in over USB. Chrome & Edge support Web MIDI.', action: <Button variant="ghost" onClick={() => openMidiPanel(true)}>Open MIDI Setup →</Button> },
          { n: 2, title: 'MIDI Learn', body: 'Click a pad on screen, strike the real pad — mapped. Works with any brand.', action: null },
          { n: 3, title: 'No kit? No problem', body: 'Keyboard fallback is on: Space = kick, J = snare, K = hi-hat.', action: null },
        ].map((s) => (
          <Card key={s.n} className="p-4">
            <div className="mb-1 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-2/20 font-display text-xs font-bold text-[#c4b5fd]">
                {s.n}
              </span>
              <h3 className="font-display text-sm font-semibold">{s.title}</h3>
            </div>
            <p className="text-xs leading-relaxed text-ink-dim">{s.body}</p>
            {s.action}
          </Card>
        ))}
      </section>

      {/* ── Free play ── */}
      <section className="mb-8">
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="font-display text-[15px] font-semibold">Free Play</h3>
            <p className="text-xs text-ink-dim">Just you, the kit and a metronome. No scoring, all groove.</p>
          </div>
          <Button variant="outline" onClick={startFreePlay}>
            🥁 Open Free Play
          </Button>
        </Card>
      </section>

      {/* ── Imported ── */}
      {imported.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-display text-lg font-semibold">Your Imports</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {imported.map((l) => (
              <LessonCard key={l.id} lesson={l} />
            ))}
          </div>
        </section>
      )}

      {/* ── Built-in ── */}
      <section className="mb-8">
        <h2 className="mb-3 font-display text-lg font-semibold">Beats</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {beats.map((l) => (
            <LessonCard key={l.id} lesson={l} />
          ))}
        </div>
      </section>

      <section className="mb-10">
        <h2 className="mb-3 font-display text-lg font-semibold">Rudiment Trainer</h2>
        <p className="mb-3 text-sm text-ink-dim">Each rudiment ramps up in speed bar by bar — chase the metronome.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rudiments.map((l) => (
            <LessonCard key={l.id} lesson={l} />
          ))}
        </div>
      </section>

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#0b0e14cc]">
          <div className="rounded-2xl border-2 border-dashed border-accent px-10 py-8 font-display text-xl font-semibold text-accent">
            Drop your .mid file to import
          </div>
        </div>
      )}
    </div>
  );
}
