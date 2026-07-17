/**
 * components/ResultsScreen.tsx — Post-lesson report.
 *
 *  • Score / accuracy / max combo, mastery badge earned
 *  • Judgment counts
 *  • Per-pad timing breakdown ("Your hi-hat is 12 ms late on average")
 *  • Accuracy history sparkline (hand-rolled SVG — no chart lib on purpose)
 *  • Replay · "Practice weak section" (auto-loops the worst 8 s window)
 */
import { useMemo } from 'react';
import { getEffectivePadColor, PAD_BY_ID } from '../core/gmDrumMap';
import type { Judgment } from '../core/types';
import { useAppStore } from '../store/useAppStore';
import { Button, Card } from './ui';

const JUDGMENTS: { key: Judgment; label: string; color: string }[] = [
  { key: 'PERFECT', label: 'Perfect', color: '#4cc2ff' },
  { key: 'GOOD', label: 'Good', color: '#34d399' },
  { key: 'EARLY', label: 'Early', color: '#fbbf24' },
  { key: 'LATE', label: 'Late', color: '#f59e0b' },
  { key: 'MISS', label: 'Miss', color: '#f87171' },
];

function Sparkline({ points }: { points: { accuracy: number }[] }) {
  const w = 260;
  const h = 56;
  if (points.length < 2) {
    return <p className="text-xs text-ink-dim">Play again to start your accuracy trend.</p>;
  }
  const xs = points.map((_, i) => (i / (points.length - 1)) * (w - 8) + 4);
  const ys = points.map((p) => h - 6 - (Math.max(0, Math.min(100, p.accuracy)) / 100) * (h - 12));
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
  const last = points.length - 1;
  return (
    <svg width={w} height={h} className="max-w-full" role="img" aria-label="Accuracy history">
      <line x1="4" x2={w - 4} y1={h - 6} y2={h - 6} stroke="#232a3a" strokeWidth="1" />
      <path d={d} fill="none" stroke="#4cc2ff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xs[last]} cy={ys[last]} r="3.5" fill="#4cc2ff" />
    </svg>
  );
}

export default function ResultsScreen() {
  const lastResults = useAppStore((s) => s.lastResults);
  const getLesson = useAppStore((s) => s.getLesson);
  const progress = useAppStore((s) => s.progress);
  const startLesson = useAppStore((s) => s.startLesson);
  const setView = useAppStore((s) => s.setView);
  const setPendingLoop = useAppStore((s) => s.setPendingLoop);
  const padColors = useAppStore((s) => s.settings.padColors);

  const lesson = useMemo(
    () => getLesson(lastResults?.lessonId ?? null),
    [getLesson, lastResults?.lessonId],
  );

  if (!lastResults) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Button onClick={() => setView('library')}>← Back to library</Button>
      </div>
    );
  }

  const { stats, weakSection, lessonId } = lastResults;
  const prog = lessonId ? progress[lessonId] : undefined;
  const mastery = prog?.mastery ?? 'none';
  const total = Math.max(1, stats.totalNotes);

  const replay = () => lessonId && startLesson(lessonId);
  const practiceWeak = () => {
    if (!lessonId || !weakSection) return;
    setPendingLoop(weakSection);
    startLesson(lessonId);
  };

  const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-4 py-8">
      <div className="dl-fade-up">
        {/* ── Headline ── */}
        <div className="mb-6 text-center">
          <p className="text-sm text-ink-dim">{lesson?.title ?? 'Lesson complete'}</p>
          <h1 className="font-display text-5xl font-bold tracking-tight">
            {stats.accuracy.toFixed(1)}
            <span className="text-2xl text-ink-dim">%</span>
          </h1>
          <p className="mt-1 text-sm text-ink-dim">
            {stats.score.toLocaleString()} pts · max combo {stats.maxCombo}
            {mastery !== 'none' && (
              <span className="ml-2">
                {mastery === 'gold' ? '🥇 Gold' : mastery === 'silver' ? '🥈 Silver' : '🥉 Bronze'} mastery
              </span>
            )}
          </p>
        </div>

        {/* ── Judgment bar ── */}
        <Card className="mb-4 p-4">
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-panel-2">
            {JUDGMENTS.map((j) => {
              const n = stats.counts[j.key] ?? 0;
              if (!n) return null;
              return (
                <div key={j.key} style={{ width: `${(n / total) * 100}%`, background: j.color }} title={`${j.label}: ${n}`} />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
            {JUDGMENTS.map((j) => (
              <span key={j.key} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: j.color }} />
                <span className="text-ink-dim">{j.label}</span>
                <span className="font-mono font-semibold tabular-nums">{stats.counts[j.key] ?? 0}</span>
              </span>
            ))}
            {stats.strayHits > 0 && (
              <span className="text-ink-dim">
                + {stats.strayHits} stray hit{stats.strayHits === 1 ? '' : 's'} (not penalized)
              </span>
            )}
          </div>
        </Card>

        <div className="mb-4 grid gap-4 md:grid-cols-2">
          {/* ── Per-pad breakdown ── */}
          <Card className="p-4">
            <h2 className="mb-3 font-display text-sm font-semibold">Per-pad timing</h2>
            {stats.perPad.length === 0 ? (
              <p className="text-xs text-ink-dim">No pad data for this run.</p>
            ) : (
              <ul className="space-y-2.5">
                {stats.perPad.map((p) => {
                  const pad = PAD_BY_ID[p.padId];
                  const tendency =
                    p.hits === 0
                      ? 'all missed'
                      : Math.abs(p.meanDeltaMs) < 5
                        ? 'dead on time'
                        : `${Math.abs(p.meanDeltaMs).toFixed(0)} ms ${p.meanDeltaMs > 0 ? 'late' : 'early'} on average`;
                  return (
                    <li key={p.padId} className="flex items-center gap-3 text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: getEffectivePadColor(p.padId, padColors) }} />
                      <span className="w-20 shrink-0">{pad?.label ?? p.padId}</span>
                      {/* early/late meter: center = on time */}
                      <div className="relative h-1.5 flex-1 rounded-full bg-panel-2">
                        <div className="absolute left-1/2 top-[-3px] h-3 w-px bg-line" />
                        {p.hits > 0 && (
                          <div
                            className="absolute top-[-2px] h-2.5 w-2.5 -translate-x-1/2 rounded-full"
                            style={{
                              left: `${50 + Math.max(-50, Math.min(50, (p.meanDeltaMs / 100) * 50))}%`,
                              background: Math.abs(p.meanDeltaMs) < 20 ? '#34d399' : '#fbbf24',
                            }}
                          />
                        )}
                      </div>
                      <span className="w-40 shrink-0 text-right text-xs text-ink-dim">
                        {tendency} · {p.hits}/{p.hits + p.misses}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* ── History ── */}
          <Card className="p-4">
            <h2 className="mb-3 font-display text-sm font-semibold">Accuracy history</h2>
            <Sparkline points={prog?.history ?? []} />
            {prog && (
              <p className="mt-2 text-xs text-ink-dim">
                Best: {prog.bestAccuracy.toFixed(1)}% · {prog.plays} total play{prog.plays === 1 ? '' : 's'}
              </p>
            )}
          </Card>
        </div>

        {/* ── Actions ── */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="primary" className="!px-6 !py-2.5" onClick={replay} disabled={!lessonId}>
            ↺ Replay
          </Button>
          {weakSection && lessonId && (
            <Button variant="outline" className="!border-accent-2 !text-[#c4b5fd]" onClick={practiceWeak}>
              🎯 Practice weak section ({fmt(weakSection.start)}–{fmt(weakSection.end)})
            </Button>
          )}
          <Button variant="ghost" onClick={() => setView('library')}>
            Back to library
          </Button>
        </div>
        <p className="mt-3 text-center text-xs text-ink-dim">
          Tip: replay at 70–80 % speed until every pad meter sits green, then bring it back up.
        </p>
      </div>
    </div>
  );
}
