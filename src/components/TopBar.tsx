/**
 * components/TopBar.tsx — App chrome: logo, MIDI status pill, panel buttons.
 */
import { useEffect, useState } from 'react';
import { midiService } from '../services/MidiService';
import { useAppStore } from '../store/useAppStore';
import { Button } from './ui';
import AboutSupport from './AboutSupport';

function useMidiStatus() {
  const [, bump] = useState(0);
  useEffect(() => midiService.onChange(() => bump((n) => n + 1)), []);
  const inputs = midiService.listInputs();
  const selected = inputs.find((i) => i.id === midiService.selectedInputId) ?? null;
  return { selected, count: inputs.length, error: midiService.initError };
}

export default function TopBar() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const openSettings = useAppStore((s) => s.openSettings);
  const openMidiPanel = useAppStore((s) => s.openMidiPanel);
  const { selected, error } = useMidiStatus();
  const [aboutOpen, setAboutOpen] = useState(false);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel/70 px-4 backdrop-blur">
      <button
        className="flex items-center gap-2.5 cursor-pointer"
        onClick={() => setView('library')}
        aria-label="Go to library"
      >
        <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
          <circle cx="16" cy="16" r="13" fill="none" stroke="#4cc2ff" strokeWidth="2.5" />
          <circle cx="16" cy="16" r="6" fill="#8b5cf6" />
          <line x1="22" y1="4" x2="28" y2="10" stroke="#e7ecf5" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <span className="font-display text-[17px] font-bold tracking-tight">
          Midi<span className="text-accent">Beats</span>
        </span>
      </button>

      {view !== 'library' && (
        <Button variant="ghost" onClick={() => setView('library')}>
          ← Library
        </Button>
      )}

      <div className="flex-1" />

      {/* MIDI status pill */}
      <button
        onClick={() => openMidiPanel(true)}
        className="hidden items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-ink-dim hover:border-[#38445e] sm:flex cursor-pointer"
        title="MIDI setup"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            selected ? 'bg-good' : error ? 'bg-bad' : 'bg-warn'
          }`}
        />
        {selected ? selected.name : error ? 'MIDI unavailable' : 'No kit connected'}
      </button>

      <Button variant="outline" onClick={() => openMidiPanel(true)}>
        🎛 MIDI Setup
      </Button>
      <Button variant="ghost" onClick={() => setAboutOpen(true)} aria-label="About">
        About
      </Button>
      <Button variant="ghost" onClick={() => openSettings(true)} aria-label="Settings">
        ⚙︎
      </Button>
      <AboutSupport open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </header>
  );
}