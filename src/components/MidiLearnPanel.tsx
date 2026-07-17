/**
 * components/MidiLearnPanel.tsx — Device picker, mapping profiles, MIDI Learn.
 *
 * MIDI Learn flow: tap "Learn" on a visual pad → strike the physical pad →
 * that note number binds to the pad (many-to-one supported: hit rim + head
 * while learning the snare twice and both notes map to it).
 */
import React, { useEffect, useRef, useState } from 'react';
import { getEffectivePadColor, VISUAL_PADS } from '../core/gmDrumMap';
import { midiService, type PadHit } from '../services/MidiService';
import { useAppStore } from '../store/useAppStore';
import KitMap from './KitMap';
import { Button, Drawer, SectionTitle, Select } from './ui';

/** Re-render on any midiService change and expose a live snapshot. */
function useMidi() {
  const [, bump] = useState(0);
  useEffect(() => midiService.onChange(() => bump((n) => n + 1)), []);
  return midiService;
}

function LastHitMonitor() {
  const padColors = useAppStore((s) => s.settings.padColors);
  const [hit, setHit] = useState<PadHit | null>(null);
  useEffect(() => midiService.onHit(setHit), []);
  if (!hit) {
    return (
      <p className="text-xs text-ink-dim">
        Strike a pad (or press a key) — incoming notes appear here.
      </p>
    );
  }
  const pad = VISUAL_PADS.find((p) => p.id === hit.padId);
  const color = pad ? getEffectivePadColor(pad.id, padColors) : null;
  return (
    <div className="flex items-center gap-3 font-mono text-xs">
      <span className="rounded bg-panel-2 px-2 py-1">note {hit.midiNote}</span>
      <span className="rounded bg-panel-2 px-2 py-1">vel {(hit.velocity * 127).toFixed(0)}</span>
      <span className="rounded bg-panel-2 px-2 py-1">ch {hit.channel + 1}</span>
      <span>→</span>
      {pad && color ? (
        <span className="rounded px-2 py-1 font-semibold" style={{ background: `${color}22`, color }}>
          {pad.label}
        </span>
      ) : (
        <span className="rounded bg-[#f8717118] px-2 py-1 text-bad">unmapped</span>
      )}
    </div>
  );
}

export default function MidiLearnPanel() {
  const open = useAppStore((s) => s.midiPanelOpen);
  const openMidiPanel = useAppStore((s) => s.openMidiPanel);
  const padColors = useAppStore((s) => s.settings.padColors);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const midi = useMidi();
  const fileInput = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const inputs = midi.listInputs();
  const learning = midi.learnTargetPadId;

  const setPadColor = (padId: string, color: string) => {
    updateSettings({ padColors: { ...padColors, [padId]: color } });
  };
  const resetPadColors = () => {
    updateSettings({ padColors: {} });
  };
  const hasColorOverrides = Object.keys(padColors).length > 0;

  // Leaving the panel cancels a pending learn.
  useEffect(() => {
    if (!open) midi.cancelLearn();
  }, [open, midi]);

  const exportProfile = () => {
    const json = midi.exportProfileJSON(midi.activeProfileId);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const name = midi.profiles.find((p) => p.id === midi.activeProfileId)?.name ?? 'mapping';
    a.download = `${name.replace(/[^\w-]+/g, '_')}.drummap.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      midi.importProfileJSON(await file.text());
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Drawer open={open} onClose={() => openMidiPanel(false)} title="MIDI Setup" width="max-w-lg">
      {/* ── Device ── */}
      <SectionTitle>Drum kit (MIDI input)</SectionTitle>
      {midi.initError ? (
        <p className="rounded-lg border border-[#5b2530] bg-[#f8717110] px-3 py-2 text-sm text-bad">
          {midi.initError}
        </p>
      ) : inputs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-4 text-sm text-ink-dim">
          <p className="mb-1 font-medium text-ink">No MIDI devices found.</p>
          <p>
            Connect your e-drum kit over USB — it appears here automatically (hot-plug supported). Meanwhile the
            keyboard fallback keeps everything playable.
          </p>
        </div>
      ) : (
        <Select
          ariaLabel="MIDI input device"
          className="w-full"
          value={midi.selectedInputId ?? ''}
          onChange={(v) => midi.selectInput(v || null)}
          options={inputs.map((i) => ({
            value: i.id,
            label: `${i.name}${i.manufacturer ? ` — ${i.manufacturer}` : ''}`,
          }))}
        />
      )}

      <div className="mt-3 rounded-lg border border-line p-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
          MIDI monitor
        </div>
        <LastHitMonitor />
      </div>

      {/* ── Kit map ── */}
      <SectionTitle>Kit map</SectionTitle>
      <p className="mb-3 text-xs leading-relaxed text-ink-dim">
        Hit any pad on your kit — the matching piece lights up and its name shows below. Useful for figuring out
        which physical pad corresponds to which part before you commit to a mapping.
      </p>
      <KitMap padColors={padColors} />

      {/* ── Profiles ── */}
      <SectionTitle>Mapping profile</SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          ariaLabel="Mapping profile"
          className="min-w-44 flex-1"
          value={midi.activeProfileId}
          onChange={(v) => midi.setActiveProfile(v)}
          options={midi.profiles.map((p) => ({ value: p.id, label: p.name }))}
        />
        <Button
          onClick={() => {
            const name = window.prompt('Profile name (e.g. "Roland TD-17 Studio"):', 'My Kit');
            if (name) midi.createProfile(name, true);
          }}
        >
          + New
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const p = midi.profiles.find((x) => x.id === midi.activeProfileId);
            const name = window.prompt('Rename profile:', p?.name ?? '');
            if (name) midi.renameProfile(midi.activeProfileId, name);
          }}
          disabled={midi.activeProfileId === 'gm-default'}
        >
          Rename
        </Button>
        <Button
          variant="danger"
          onClick={() => midi.deleteProfile(midi.activeProfileId)}
          disabled={midi.activeProfileId === 'gm-default'}
        >
          Delete
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="ghost" onClick={exportProfile}>⬇ Export JSON</Button>
        <Button variant="ghost" onClick={() => fileInput.current?.click()}>⬆ Import JSON</Button>
        <Button variant="ghost" onClick={() => midi.resetActiveToGM()}>Reset to GM defaults</Button>
        <input ref={fileInput} type="file" hidden accept=".json" onChange={(e) => void importProfile(e)} />
      </div>
      {importError && <p className="mt-2 text-xs text-bad">{importError}</p>}

      {/* ── MIDI Learn ── */}
      <SectionTitle>MIDI Learn</SectionTitle>
      <p className="mb-3 text-xs leading-relaxed text-ink-dim">
        Tap <span className="text-ink">Learn</span> on a pad below, then strike the matching pad on your kit.
        Learn the same pad twice to bind extra notes (rim shots, alternate zones) — many-to-one is fully supported.
        <br />
        Click the colored dot next to any pad to recolor it — colors apply everywhere (lanes, notes, results).
      </p>

      {hasColorOverrides && (
        <div className="mb-3 flex items-center justify-end">
          <Button variant="ghost" onClick={resetPadColors}>Reset colors to defaults</Button>
        </div>
      )}

      {learning && (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-accent bg-[#4cc2ff0f] px-3 py-2 text-sm">
          <span>
            🎯 Strike your <strong>{VISUAL_PADS.find((p) => p.id === learning)?.label}</strong> now…
          </span>
          <Button variant="ghost" onClick={() => midi.cancelLearn()}>Cancel</Button>
        </div>
      )}

      <div className="space-y-2">
        {VISUAL_PADS.map((pad) => {
          const notes = midi.notesForPad(pad.id);
          const isLearning = learning === pad.id;
          const effective = getEffectivePadColor(pad.id, padColors);
          return (
            <div
              key={pad.id}
              className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                isLearning ? 'border-accent' : 'border-line'
              }`}
            >
              <label
                className="relative h-4 w-4 shrink-0 cursor-pointer rounded-full ring-1 ring-inset ring-black/30"
                style={{ background: effective }}
                title={`Change ${pad.label} color`}
                aria-label={`Change ${pad.label} color`}
              >
                {/* Native color picker sits invisibly on top of the swatch. */}
                <input
                  type="color"
                  value={effective}
                  onChange={(e) => setPadColor(pad.id, e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
              <span className="w-24 shrink-0 text-sm font-medium">{pad.label}</span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {notes.length === 0 && <span className="text-xs text-ink-dim">no notes mapped</span>}
                {notes.map((n) => (
                  <button
                    key={n}
                    className="group/chip flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-ink-dim hover:border-[#5b2530] hover:text-bad cursor-pointer"
                    title={`Unmap note ${n}`}
                    onClick={() => midi.unmapNote(n)}
                  >
                    {n} <span className="opacity-40 group-hover/chip:opacity-100">✕</span>
                  </button>
                ))}
              </div>
              <Button
                variant={isLearning ? 'primary' : 'outline'}
                className="!px-3 !py-1.5"
                onClick={() => (isLearning ? midi.cancelLearn() : midi.startLearn(pad.id))}
              >
                {isLearning ? 'Listening…' : 'Learn'}
              </Button>
            </div>
          );
        })}
      </div>
      <div className="h-8" />
    </Drawer>
  );
}
