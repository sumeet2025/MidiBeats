/**
 * ─────────────────────────────────────────────────────────────────────────────
 * services/AudioEngine.ts — Low-latency drum voice + metronome engine.
 *
 * LATENCY STRATEGY
 *  • One AudioContext, created with { latencyHint: 'interactive' }.
 *  • Every drum voice is SYNTHESIZED from pre-rendered AudioBuffers (noise) and
 *    oscillator envelopes — no sample fetches, no decode stalls, nothing to
 *    load. First hit is as fast as the ten-thousandth.
 *  • Triggering a voice = a handful of node allocations + `start(0)`. On a
 *    healthy machine this lands within one audio quantum (128 samples ≈ 2.7 ms
 *    @48 kHz), keeping total pad→sound well under the 15 ms budget.
 *  • The metronome is scheduled AHEAD on the audio clock (look-ahead pattern),
 *    so main-thread jank can never make it drift.
 *
 * Why not Tone.js here? Tone is great for musical scheduling, but for a
 * percussive trigger path every layer costs microseconds and abstraction.
 * Raw Web Audio keeps the hit path minimal and mirrors what the JUCE port
 * will do (voice pool + ADSR on the audio thread). Tone.js remains a fine
 * choice when v2 adds audio-file backing tracks (pitch-preserving stretch).
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type MetronomeSound = 'click' | 'woodblock' | 'cowbell';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private metronomeGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  /** Lazily create the context (must happen after a user gesture on iOS/Safari). */
  ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.metronomeGain = this.ctx.createGain();
      this.metronomeGain.gain.value = 0.7;
      this.metronomeGain.connect(this.master);
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Sample-accurate clock — the timing authority for the whole app. */
  now(): number {
    return this.ensureContext().currentTime;
  }

  /** Reported output latency (used as the starting point for calibration). */
  reportedOutputLatencyMs(): number {
    const ctx = this.ensureContext();
    const s = (ctx.outputLatency ?? ctx.baseLatency ?? 0) * 1000;
    return Math.round(s);
  }

  setMasterVolume(v: number) {
    if (this.master) this.master.gain.value = v;
  }

  setMetronomeVolume(v: number) {
    if (this.metronomeGain) this.metronomeGain.gain.value = v;
  }

  /** Fire a drum voice for a visual pad. `when` in ctx time (0 = ASAP). */
  trigger(padId: string, velocity = 0.8, when = 0) {
    const ctx = this.ensureContext();
    const t = when || ctx.currentTime;
    const v = Math.pow(Math.max(0.05, Math.min(1, velocity)), 1.4);
    switch (padId) {
      case 'kick': this.kick(ctx, t, v); break;
      case 'snare': this.snare(ctx, t, v); break;
      case 'hh': this.hat(ctx, t, v, 0.045); break;
      case 'hh-open': this.hat(ctx, t, v, 0.45); break;
      case 'tom1': this.tom(ctx, t, v, 210); break;
      case 'tom2': this.tom(ctx, t, v, 160); break;
      case 'floor': this.tom(ctx, t, v, 115); break;
      case 'crash': this.cymbal(ctx, t, v, 1.6, 5200); break;
      case 'ride': this.cymbal(ctx, t, v, 1.0, 7800, true); break;
      default: this.snare(ctx, t, v);
    }
  }

  /** Schedule a metronome click at an absolute ctx time (look-ahead scheduling). */
  scheduleClick(when: number, accent: boolean, sound: MetronomeSound) {
    const ctx = this.ensureContext();
    const out = this.metronomeGain!;
    const g = ctx.createGain();
    g.connect(out);
    const vel = accent ? 1 : 0.6;

    if (sound === 'click') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = accent ? 1800 : 1320;
      osc.connect(g);
      g.gain.setValueAtTime(vel, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.03);
      osc.start(when);
      osc.stop(when + 0.05);
    } else if (sound === 'woodblock') {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(accent ? 1050 : 820, when);
      osc.frequency.exponentialRampToValueAtTime(400, when + 0.04);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 4;
      osc.connect(f).connect(g);
      g.gain.setValueAtTime(vel, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.07);
      osc.start(when);
      osc.stop(when + 0.09);
    } else {
      // cowbell: two detuned squares (classic 808 recipe)
      for (const freq of [540, 800]) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = accent ? freq * 1.06 : freq;
        const og = ctx.createGain();
        og.gain.setValueAtTime(vel * 0.4, when);
        og.gain.exponentialRampToValueAtTime(0.001, when + 0.14);
        osc.connect(og).connect(g);
        g.gain.value = 1;
        osc.start(when);
        osc.stop(when + 0.16);
      }
    }
  }

  // ── Voices ────────────────────────────────────────────────────────────────

  private kick(ctx: AudioContext, t: number, v: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(v * 1.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.3);
    // beater click
    this.noiseBurst(ctx, t, v * 0.5, 0.012, 'highpass', 3000);
  }

  private snare(ctx: AudioContext, t: number, v: number) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, t);
    osc.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(v * 0.7, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.14);
    // wires
    this.noiseBurst(ctx, t, v, 0.2, 'bandpass', 1900, 0.9);
    this.noiseBurst(ctx, t, v * 0.6, 0.08, 'highpass', 6000);
  }

  private hat(ctx: AudioContext, t: number, v: number, decay: number) {
    this.noiseBurst(ctx, t, v * 0.8, decay, 'highpass', 8200);
    this.noiseBurst(ctx, t, v * 0.35, decay * 0.7, 'bandpass', 10500, 2);
  }

  private tom(ctx: AudioContext, t: number, v: number, pitch: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch * 1.3, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.72, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.34);
    this.noiseBurst(ctx, t, v * 0.25, 0.02, 'highpass', 2500);
  }

  private cymbal(ctx: AudioContext, t: number, v: number, decay: number, hp: number, ping = false) {
    this.noiseBurst(ctx, t, v * 0.7, decay, 'highpass', hp);
    this.noiseBurst(ctx, t, v * 0.4, decay * 0.6, 'bandpass', hp * 1.6, 1.5);
    if (ping) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 940;
      const g = ctx.createGain();
      g.gain.setValueAtTime(v * 0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(g).connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.52);
    }
  }

  private noiseBurst(
    ctx: AudioContext,
    t: number,
    v: number,
    decay: number,
    filterType: BiquadFilterType,
    freq: number,
    q = 1,
  ) {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + decay + 0.05);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }
}

/** Singleton — one context per app, shared timing authority. */
export const audioEngine = new AudioEngine();

/**
 * Latency calibration session ("tap along with the click"):
 * plays N clicks on the audio clock; each user tap is compared with the
 * nearest click; the median offset becomes settings.latencyOffsetMs, which
 * the scoring path subtracts from every hit timestamp.
 */
export class CalibrationSession {
  private clickTimes: number[] = [];
  private offsets: number[] = [];
  onProgress: ((tapCount: number, total: number) => void) | null = null;
  onDone: ((medianOffsetMs: number) => void) | null = null;
  private readonly total = 8;
  private active = true;

  constructor(private sound: MetronomeSound = 'click') {
    const ctx = audioEngine.ensureContext();
    const start = ctx.currentTime + 0.8;
    for (let i = 0; i < this.total + 2; i++) {
      const t = start + i * 0.6;
      audioEngine.scheduleClick(t, i % 4 === 0, this.sound);
      if (i >= 2) this.clickTimes.push(t); // ignore the first two (settling)
    }
  }

  /** Call with the ctx-time of a user tap (pad hit or key press). */
  registerTap(ctxTime: number) {
    if (!this.active || this.clickTimes.length === 0) return;
    let best = Infinity;
    for (const c of this.clickTimes) {
      const d = ctxTime - c;
      if (Math.abs(d) < Math.abs(best)) best = d;
    }
    if (Math.abs(best) < 0.3) {
      this.offsets.push(best * 1000);
      this.onProgress?.(this.offsets.length, this.total);
      if (this.offsets.length >= this.total) this.finish();
    }
  }

  cancel() {
    this.active = false;
  }

  private finish() {
    this.active = false;
    const sorted = [...this.offsets].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    this.onDone?.(Math.round(median));
  }
}
