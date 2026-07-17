/**
 * core/gmDrumMap.ts — The visual drum kit and the General MIDI default mapping.
 * Pure data. Portable to C++ as static tables.
 */
import type { MappingProfile, VisualPad } from './types';

/** The on-screen kit. Lane order is left → right (vertical) / top → bottom (horizontal). */
export const VISUAL_PADS: VisualPad[] = [
  { id: 'crash',   label: 'Crash',      shortLabel: 'CR', color: '#f6c453', kind: 'cymbal', order: 0 },
  { id: 'hh',      label: 'Hi-Hat',     shortLabel: 'HH', color: '#35d0e8', kind: 'hihat',  order: 1 },
  { id: 'hh-open', label: 'Open Hat',   shortLabel: 'OH', color: '#8ce3f2', kind: 'hihat',  order: 2 },
  { id: 'snare',   label: 'Snare',      shortLabel: 'SN', color: '#ff5d73', kind: 'snare',  order: 3 },
  { id: 'tom1',    label: 'Tom 1',      shortLabel: 'T1', color: '#b18cff', kind: 'tom',    order: 4 },
  { id: 'tom2',    label: 'Tom 2',      shortLabel: 'T2', color: '#9268f7', kind: 'tom',    order: 5 },
  { id: 'floor',   label: 'Floor Tom',  shortLabel: 'FT', color: '#7a4ee8', kind: 'tom',    order: 6 },
  { id: 'ride',    label: 'Ride',       shortLabel: 'RD', color: '#4ade9c', kind: 'cymbal', order: 7 },
  { id: 'kick',    label: 'Kick',       shortLabel: 'KK', color: '#ff9f43', kind: 'kick',   order: 8 },
];

export const PAD_BY_ID: Record<string, VisualPad> = Object.fromEntries(
  VISUAL_PADS.map((p) => [p.id, p]),
);

/**
 * Resolve the color for a pad, honoring user overrides.
 * `overrides` is expected to come from `settings.padColors` and is optional so
 * this stays safe to call from places that don't have Settings in scope.
 */
export function getEffectivePadColor(
  padId: string,
  overrides?: Record<string, string>,
): string {
  const override = overrides?.[padId];
  if (override && /^#[0-9a-fA-F]{6}$/.test(override)) return override;
  return PAD_BY_ID[padId]?.color ?? '#888888';
}

/**
 * Return VISUAL_PADS with any user color overrides applied. Callers get a
 * fresh array — safe to iterate without worrying about mutating the constant.
 */
export function getEffectivePads(overrides?: Record<string, string>): VisualPad[] {
  if (!overrides || Object.keys(overrides).length === 0) return VISUAL_PADS.slice();
  return VISUAL_PADS.map((p) => ({ ...p, color: getEffectivePadColor(p.id, overrides) }));
}

/**
 * General MIDI percussion (channel 10) defaults — many-to-one on purpose:
 * e.g. both 38 (Acoustic Snare) and 40 (Electric Snare) land on the Snare pad,
 * so most e-kits work out of the box before any MIDI Learn.
 */
export const GM_NOTE_TO_PAD: Record<number, string> = {
  35: 'kick', 36: 'kick',
  37: 'snare', 38: 'snare', 40: 'snare', 39: 'snare',
  42: 'hh', 44: 'hh', 22: 'hh',
  46: 'hh-open', 26: 'hh-open',
  48: 'tom1', 50: 'tom1',
  45: 'tom2', 47: 'tom2',
  41: 'floor', 43: 'floor',
  49: 'crash', 55: 'crash', 57: 'crash', 52: 'crash',
  51: 'ride', 53: 'ride', 59: 'ride',
};

/** A canonical GM note per pad — used to synthesize hits from the keyboard fallback. */
export const PAD_TO_GM_NOTE: Record<string, number> = {
  kick: 36, snare: 38, hh: 42, 'hh-open': 46,
  tom1: 48, tom2: 45, floor: 41, crash: 49, ride: 51,
};

export function makeDefaultProfile(): MappingProfile {
  const now = Date.now();
  return {
    id: 'gm-default',
    name: 'General MIDI (default)',
    noteToPad: { ...GM_NOTE_TO_PAD },
    createdAt: now,
    updatedAt: now,
  };
}

/** QWERTY fallback so the whole app is testable without a kit. */
export const KEYBOARD_TO_PAD: Record<string, string> = {
  Space: 'kick',
  KeyJ: 'snare',
  KeyK: 'hh',
  KeyL: 'hh-open',
  KeyF: 'tom1',
  KeyD: 'tom2',
  KeyS: 'floor',
  KeyU: 'crash',
  KeyI: 'ride',
};
