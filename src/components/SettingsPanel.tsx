/**
 * components/SettingsPanel.tsx — Timing windows, visuals, audio, calibration.
 *
 * Latency calibration: we play 10 steady clicks (first 2 ignored), the user
 * plays along on any pad/key, and the median tap-vs-click offset becomes
 * `latencyOffsetMs`, which the session subtracts from every hit timestamp.
 */
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../core/types';
import { audioEngine, CalibrationSession } from '../services/AudioEngine';
import { midiService } from '../services/MidiService';
import { useAppStore } from '../store/useAppStore';
import { Button, Drawer, SectionTitle, Select, Slider, Toggle } from './ui';

function CalibrationBlock() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [running, setRunning] = useState(false);
  const [taps, setTaps] = useState(0);
  const [result, setResult] = useState<number | null>(null);
  const calRef = useRef<CalibrationSession | null>(null);

  useEffect(() => () => calRef.current?.cancel(), []);

  const begin = () => {
    audioEngine.ensureContext();
    setResult(null);
    setTaps(0);
    setRunning(true);
    const cal = new CalibrationSession(settings.metronomeSound);
    calRef.current = cal;
    const unsub = midiService.onHit((hit) => cal.registerTap(hit.ctxTime));
    cal.onProgress = (n) => setTaps(n);
    cal.onDone = (median) => {
      unsub();
      setRunning(false);
      setResult(median);
      updateSettings({ latencyOffsetMs: Math.round(median) });
    };
  };

  const stop = () => {
    calRef.current?.cancel();
    setRunning(false);
  };

  return (
    <div className="rounded-lg border border-line bg-panel-2 p-3.5">
      <p className="mb-3 text-xs leading-relaxed text-ink-dim">
        Play along with 8 clicks on any pad or key. The median offset is subtracted from your hits so headphone /
        Bluetooth latency never costs you points. Reported output latency:{' '}
        <span className="font-mono text-ink">{audioEngine.reportedOutputLatencyMs()} ms</span>.
      </p>
      {running ? (
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <div className="mb-1 text-sm">Tap along… {taps}/8</div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${(taps / 8) * 100}%` }} />
            </div>
          </div>
          <Button variant="ghost" onClick={stop}>Cancel</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={begin}>🎯 Calibrate</Button>
          <span className="text-sm text-ink-dim">
            Current offset: <span className="font-mono text-ink">{settings.latencyOffsetMs} ms</span>
            {result !== null && <span className="ml-2 text-good">✓ saved</span>}
          </span>
          {settings.latencyOffsetMs !== 0 && (
            <Button variant="ghost" onClick={() => updateSettings({ latencyOffsetMs: 0 })}>Reset</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function SettingsPanel() {
  const open = useAppStore((s) => s.settingsOpen);
  const openSettings = useAppStore((s) => s.openSettings);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  return (
    <Drawer open={open} onClose={() => openSettings(false)} title="Settings">
      <SectionTitle>Timing windows (ms)</SectionTitle>
      <div className="space-y-4">
        <Slider
          label="Perfect  ·  |Δ| ≤"
          min={15} max={settings.windows.good} step={5}
          value={settings.windows.perfect}
          format={(v) => `±${v} ms`}
          onChange={(v) => updateSettings({ windows: { ...settings.windows, perfect: v } })}
        />
        <Slider
          label="Good  ·  |Δ| ≤"
          min={settings.windows.perfect} max={settings.windows.ok} step={5}
          value={settings.windows.good}
          format={(v) => `±${v} ms`}
          onChange={(v) => updateSettings({ windows: { ...settings.windows, good: v } })}
        />
        <Slider
          label="Early / Late  ·  |Δ| ≤ (beyond = miss)"
          min={settings.windows.good} max={300} step={5}
          value={settings.windows.ok}
          format={(v) => `±${v} ms`}
          onChange={(v) => updateSettings({ windows: { ...settings.windows, ok: v } })}
        />
        <Button variant="ghost" onClick={() => updateSettings({ windows: { ...DEFAULT_SETTINGS.windows } })}>
          Reset to defaults (50 / 100 / 150)
        </Button>
      </div>

      <SectionTitle>Visuals</SectionTitle>
      <div className="space-y-4">
        <Slider
          label="Scroll speed (lower = notes closer together)"
          min={0.2} max={2} step={0.05}
          value={settings.scrollSpeed}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={(v) => updateSettings({ scrollSpeed: v })}
        />
        <Slider
          label="Note size"
          min={0.5} max={3} step={0.1}
          value={settings.noteSize}
          format={(v) => `${v.toFixed(1)}×`}
          onChange={(v) => updateSettings({ noteSize: v })}
        />
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-sm">
            <span className="text-ink-dim">Lane width (falling layout, px per column)</span>
            <input
              type="number"
              min={60} max={400} step={10}
              value={settings.laneWidth}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) updateSettings({ laneWidth: Math.min(400, Math.max(60, Math.round(v))) });
              }}
              className="w-20 rounded border border-line bg-panel-2 px-2 py-0.5 text-right font-mono text-xs text-ink outline-none focus:border-accent"
              aria-label="Lane width in pixels"
            />
          </div>
          <input
            type="range"
            className="w-full"
            min={60} max={400} step={10}
            value={settings.laneWidth}
            onChange={(e) => updateSettings({ laneWidth: Number(e.target.value) })}
            aria-label="Lane width"
          />
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-ink-dim">Note shape</span>
          <Select
            ariaLabel="Note shape"
            value={settings.noteShape}
            onChange={(v) => updateSettings({ noteShape: v as 'pill' | 'box' })}
            options={[
              { value: 'pill', label: 'Pill (thin)' },
              { value: 'box', label: 'Box (big, kid-friendly)' },
            ]}
          />
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-ink-dim">Layout</span>
          <Select
            ariaLabel="Layout"
            value={settings.layout}
            onChange={(v) => updateSettings({ layout: v as 'vertical' | 'horizontal' })}
            options={[
              { value: 'vertical', label: 'Falling notes (Melodics)' },
              { value: 'horizontal', label: 'Horizontal lanes' },
            ]}
          />
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-ink-dim">Note labels on pads</span>
          <Toggle checked={settings.showNoteLabels} onChange={(v) => updateSettings({ showNoteLabels: v })} />
        </div>
      </div>

      <SectionTitle>Audio</SectionTitle>
      <div className="space-y-4">
        <Slider
          label="Master volume"
          min={0} max={1} step={0.05}
          value={settings.masterVolume}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => updateSettings({ masterVolume: v })}
        />
        <Slider
          label="Metronome volume"
          min={0} max={1} step={0.05}
          value={settings.metronomeVolume}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => updateSettings({ metronomeVolume: v })}
        />
        <div className="flex items-center justify-between text-sm">
          <span className="text-ink-dim">Metronome sound</span>
          <div className="flex items-center gap-2">
            <Select
              ariaLabel="Metronome sound"
              value={settings.metronomeSound}
              onChange={(v) => updateSettings({ metronomeSound: v as 'click' | 'woodblock' | 'cowbell' })}
              options={[
                { value: 'click', label: 'Click' },
                { value: 'woodblock', label: 'Woodblock' },
                { value: 'cowbell', label: 'Cowbell' },
              ]}
            />
            <Button
              variant="ghost"
              onClick={() => audioEngine.scheduleClick(audioEngine.now() + 0.05, true, settings.metronomeSound)}
            >
              ▶
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-ink-dim">Metronome during lessons</span>
          <Toggle checked={settings.metronomeOn} onChange={(v) => updateSettings({ metronomeOn: v })} />
        </div>
      </div>

      <SectionTitle>Latency calibration</SectionTitle>
      <CalibrationBlock />

      <SectionTitle>Input</SectionTitle>
      <div className="flex items-center justify-between text-sm">
        <div>
          <div className="text-ink-dim">Keyboard fallback</div>
          <div className="text-xs text-ink-dim/70">Space kick · J snare · K/L hats · F/D/S toms · U/I cymbals</div>
        </div>
        <Toggle
          checked={settings.keyboardFallback}
          onChange={(v) => {
            updateSettings({ keyboardFallback: v });
            midiService.setKeyboardEnabled(v);
          }}
        />
      </div>
      <div className="h-8" />
    </Drawer>
  );
}