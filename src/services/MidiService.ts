/**
 * ─────────────────────────────────────────────────────────────────────────────
 * services/MidiService.ts — Singleton MIDI I/O + intelligent pad mapping.
 *
 * RESPONSIBILITIES
 *  • Enumerate MIDI inputs (Web MIDI API), hot-plug aware via onstatechange.
 *  • Listen to noteon/noteoff on ALL channels (drum kits usually use ch10 /
 *    index 9, but plenty of modules send on others — we accept everything and
 *    let the mapping decide what a note means).
 *  • MIDI Learn: user picks a visual pad, strikes a physical pad, we bind that
 *    note number to the pad. Many-to-one supported by design (a plain
 *    note→padId dictionary).
 *  • Named mapping profiles (JSON), persisted to localStorage, import/export.
 *  • Broadcast every mapped hit to subscribers (audio, scoring, visualizer)
 *    with an AudioContext timestamp — timestamps are converted from the MIDI
 *    event's DOMHighResTimeStamp so scheduling jitter on the main thread does
 *    NOT pollute scoring accuracy.
 *  • QWERTY keyboard fallback so everything is testable without hardware.
 *
 * LATENCY / THREADING NOTE
 *  Web MIDI callbacks arrive on the main thread, but `event.timeStamp` is
 *  captured by the browser at the driver level. We convert it to the audio
 *  clock and score against THAT, so even if a callback is delayed by a busy
 *  frame, the judged timing is still correct. Audio triggering happens
 *  immediately in the callback (a few node allocs — sub-millisecond).
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { KEYBOARD_TO_PAD, PAD_TO_GM_NOTE, makeDefaultProfile } from '../core/gmDrumMap';
import type { MappingProfile } from '../core/types';
import { audioEngine } from './AudioEngine';

export interface PadHit {
  padId: string | null; // null = unmapped note (shown in the MIDI monitor)
  midiNote: number;
  velocity: number; // 0..1
  channel: number;
  /** Timestamp on the AudioContext clock, in seconds. Timing authority. */
  ctxTime: number;
  source: 'midi' | 'keyboard' | 'pointer';
}

export interface MidiInputInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

type HitListener = (hit: PadHit) => void;
type VoidListener = () => void;

const PROFILES_KEY = 'dl.mappingProfiles.v1';
const ACTIVE_PROFILE_KEY = 'dl.activeProfile.v1';
const ACTIVE_INPUT_KEY = 'dl.activeInput.v1';

class MidiService {
  private access: MIDIAccess | null = null;
  private selectedInput: MIDIInput | null = null;

  profiles: MappingProfile[] = [];
  activeProfileId = 'gm-default';
  /** When set, the next incoming note is bound to this pad. */
  learnTargetPadId: string | null = null;

  supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  initError: string | null = null;

  private hitListeners = new Set<HitListener>();
  private changeListeners = new Set<VoidListener>();
  private keyboardEnabled = false;
  private keysDown = new Set<string>();

  constructor() {
    this.loadProfiles();
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  async init(): Promise<void> {
    if (!this.supported) {
      this.initError = 'Web MIDI is not available in this browser. Chrome or Edge recommended.';
      this.emitChange();
      return;
    }
    if (this.access) return;
    try {
      // sysex not needed for note input
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => {
        this.autoSelect();
        this.emitChange();
      };
      this.autoSelect();
      this.emitChange();
    } catch (e) {
      this.initError = `MIDI access denied: ${String(e)}`;
      this.emitChange();
    }
  }

  listInputs(): MidiInputInfo[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()].map((i) => ({
      id: i.id,
      name: i.name ?? 'Unknown device',
      manufacturer: i.manufacturer ?? '',
      state: i.state,
    }));
  }

  get selectedInputId(): string | null {
    return this.selectedInput?.id ?? null;
  }

  selectInput(id: string | null) {
    if (this.selectedInput) this.selectedInput.onmidimessage = null;
    this.selectedInput = null;
    if (id && this.access) {
      const input = this.access.inputs.get(id) ?? null;
      if (input) {
        this.selectedInput = input;
        input.onmidimessage = this.handleMessage;
        localStorage.setItem(ACTIVE_INPUT_KEY, id);
      }
    }
    this.emitChange();
  }

  /** Pick the remembered device, else the first available drum-ish input. */
  private autoSelect() {
    if (!this.access) return;
    const inputs = [...this.access.inputs.values()];
    if (this.selectedInput && inputs.some((i) => i.id === this.selectedInput!.id)) return;
    const remembered = localStorage.getItem(ACTIVE_INPUT_KEY);
    const pick = inputs.find((i) => i.id === remembered) ?? inputs[0] ?? null;
    this.selectInput(pick?.id ?? null);
  }

  // ── Incoming MIDI ─────────────────────────────────────────────────────────

  private handleMessage = (e: MIDIMessageEvent) => {
    const data = e.data;
    if (!data || data.length < 3) return;
    const status = data[0] & 0xf0;
    const channel = data[0] & 0x0f;
    const note = data[1];
    const vel = data[2];

    // note-on with velocity > 0 (velocity 0 note-ons are note-offs)
    if (status !== 0x90 || vel === 0) return;

    // Convert the driver-level DOM timestamp → AudioContext clock.
    // performance.now() and e.timeStamp share the same time origin.
    const ctx = audioEngine.ensureContext();
    const ctxTime = ctx.currentTime - (performance.now() - e.timeStamp) / 1000;

    // MIDI Learn intercepts the note before normal routing.
    if (this.learnTargetPadId) {
      this.mapNote(note, this.learnTargetPadId);
      const learned = this.learnTargetPadId;
      this.learnTargetPadId = null;
      audioEngine.trigger(learned, vel / 127);
      this.emitChange();
      return;
    }

    const padId = this.noteToPad(note);
    this.dispatch({ padId, midiNote: note, velocity: vel / 127, channel, ctxTime, source: 'midi' });
  };

  private dispatch(hit: PadHit) {
    // 1) Sound first — the ear is the harshest latency judge.
    if (hit.padId) audioEngine.trigger(hit.padId, hit.velocity);
    // 2) Everyone else (scoring engine, visualizer, MIDI monitor).
    for (const l of this.hitListeners) l(hit);
  }

  /** Programmatic hit (on-screen pad click). */
  triggerPad(padId: string, velocity = 0.8) {
    this.dispatch({
      padId,
      midiNote: PAD_TO_GM_NOTE[padId] ?? 38,
      velocity,
      channel: 9,
      ctxTime: audioEngine.now(),
      source: 'pointer',
    });
  }

  // ── Mapping / MIDI Learn ──────────────────────────────────────────────────

  get activeProfile(): MappingProfile {
    return this.profiles.find((p) => p.id === this.activeProfileId) ?? this.profiles[0];
  }

  noteToPad(note: number): string | null {
    return this.activeProfile.noteToPad[note] ?? null;
  }

  startLearn(padId: string) {
    this.learnTargetPadId = padId;
    this.emitChange();
  }

  cancelLearn() {
    this.learnTargetPadId = null;
    this.emitChange();
  }

  mapNote(note: number, padId: string) {
    this.activeProfile.noteToPad[note] = padId;
    this.activeProfile.updatedAt = Date.now();
    this.saveProfiles();
    this.emitChange();
  }

  unmapNote(note: number) {
    delete this.activeProfile.noteToPad[note];
    this.activeProfile.updatedAt = Date.now();
    this.saveProfiles();
    this.emitChange();
  }

  notesForPad(padId: string): number[] {
    return Object.entries(this.activeProfile.noteToPad)
      .filter(([, p]) => p === padId)
      .map(([n]) => Number(n))
      .sort((a, b) => a - b);
  }

  // ── Profiles ──────────────────────────────────────────────────────────────

  setActiveProfile(id: string) {
    if (this.profiles.some((p) => p.id === id)) {
      this.activeProfileId = id;
      localStorage.setItem(ACTIVE_PROFILE_KEY, id);
      this.emitChange();
    }
  }

  createProfile(name: string, cloneActive = true): MappingProfile {
    const now = Date.now();
    const p: MappingProfile = {
      id: `profile-${now.toString(36)}`,
      name,
      noteToPad: cloneActive ? { ...this.activeProfile.noteToPad } : {},
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.push(p);
    this.activeProfileId = p.id;
    this.saveProfiles();
    this.emitChange();
    return p;
  }

  renameProfile(id: string, name: string) {
    const p = this.profiles.find((x) => x.id === id);
    if (p) {
      p.name = name;
      p.updatedAt = Date.now();
      this.saveProfiles();
      this.emitChange();
    }
  }

  deleteProfile(id: string) {
    if (id === 'gm-default') return; // the default is always available
    this.profiles = this.profiles.filter((p) => p.id !== id);
    if (this.activeProfileId === id) this.activeProfileId = 'gm-default';
    this.saveProfiles();
    this.emitChange();
  }

  resetActiveToGM() {
    this.activeProfile.noteToPad = { ...makeDefaultProfile().noteToPad };
    this.activeProfile.updatedAt = Date.now();
    this.saveProfiles();
    this.emitChange();
  }

  exportProfileJSON(id: string): string {
    const p = this.profiles.find((x) => x.id === id) ?? this.activeProfile;
    return JSON.stringify(p, null, 2);
  }

  importProfileJSON(json: string): MappingProfile {
    const raw = JSON.parse(json) as Partial<MappingProfile>;
    if (!raw || typeof raw.noteToPad !== 'object' || raw.noteToPad === null) {
      throw new Error('Not a valid mapping profile (missing noteToPad).');
    }
    const now = Date.now();
    const p: MappingProfile = {
      id: `profile-${now.toString(36)}`,
      name: (raw.name as string) || 'Imported profile',
      noteToPad: Object.fromEntries(
        Object.entries(raw.noteToPad).map(([k, v]) => [Number(k), String(v)]),
      ),
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.push(p);
    this.activeProfileId = p.id;
    this.saveProfiles();
    this.emitChange();
    return p;
  }

  private loadProfiles() {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      this.profiles = raw ? (JSON.parse(raw) as MappingProfile[]) : [];
    } catch {
      this.profiles = [];
    }
    if (!this.profiles.some((p) => p.id === 'gm-default')) {
      this.profiles.unshift(makeDefaultProfile());
    }
    this.activeProfileId = localStorage.getItem(ACTIVE_PROFILE_KEY) ?? 'gm-default';
    if (!this.profiles.some((p) => p.id === this.activeProfileId)) {
      this.activeProfileId = 'gm-default';
    }
  }

  private saveProfiles() {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(this.profiles));
  }

  // ── Keyboard fallback ─────────────────────────────────────────────────────

  setKeyboardEnabled(on: boolean) {
    if (on === this.keyboardEnabled) return;
    this.keyboardEnabled = on;
    if (on) {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
    } else {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      this.keysDown.clear();
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || this.keysDown.has(e.code)) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const padId = KEYBOARD_TO_PAD[e.code];
    if (!padId) return;
    e.preventDefault();
    this.keysDown.add(e.code);
    // MIDI Learn also works from the keyboard (binds the pad's GM note).
    if (this.learnTargetPadId) {
      this.mapNote(PAD_TO_GM_NOTE[padId] ?? 38, this.learnTargetPadId);
      this.learnTargetPadId = null;
      this.emitChange();
      return;
    }
    this.dispatch({
      padId,
      midiNote: PAD_TO_GM_NOTE[padId] ?? 38,
      velocity: 0.85,
      channel: 9,
      ctxTime: audioEngine.now(),
      source: 'keyboard',
    });
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };

  // ── Subscriptions ─────────────────────────────────────────────────────────

  onHit(l: HitListener): () => void {
    this.hitListeners.add(l);
    return () => this.hitListeners.delete(l);
  }

  /** Fired on any device/profile/learn change — UI re-reads service state. */
  onChange(l: VoidListener): () => void {
    this.changeListeners.add(l);
    return () => this.changeListeners.delete(l);
  }

  private emitChange() {
    for (const l of this.changeListeners) l();
  }
}

/** Singleton instance — import this everywhere. */
export const midiService = new MidiService();
