/**
 * ─────────────────────────────────────────────────────────────────────────────
 * components/DrumVisualizer.tsx — PixiJS (WebGL) note highway + drum kit pads.
 *
 * RENDERING MODEL
 *  • One Pixi Application, one ticker. Every frame we read the session clock
 *    (audio-time authority) and *derive* note positions from
 *    (event.time − now) × pixelsPerSecond. Nothing is animated by
 *    accumulating deltas, so a dropped frame can never cause drift.
 *  • Note sprites are pooled in a Map keyed by event index; only events inside
 *    the visible time window get a live sprite. 200+ notes on screen stay at
 *    60 fps because each is a single cached Graphics.
 *  • Hit FX: notes explode into pooled particles; misses fade with a red X.
 *  • The pad row is part of the canvas: pads flash on every physical hit
 *    (subscribed to midiService), are clickable/tappable (fires the same hit
 *    pipeline), and pulse while MIDI Learn is armed.
 *
 * Two layouts, user-toggleable:
 *  • 'vertical'   — lanes side by side, notes FALL toward a hit line (Melodics)
 *  • 'horizontal' — lanes stacked, notes scroll LEFT toward the hit line
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useRef } from 'react';
import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { LessonSession } from '../core/LessonSession';
import { getEffectivePads, KEYBOARD_TO_PAD } from '../core/gmDrumMap';
import type { Judgment, LayoutMode, ResolvedEvent } from '../core/types';
import { midiService } from '../services/MidiService';

interface Props {
  sessionRef: React.MutableRefObject<LessonSession | null>;
  sessionVersion: number;
  layout: LayoutMode;
  scrollSpeed: number; // multiplier
  /** Multiplier on note size (1 = default). */
  noteSize: number;
  /** 'pill' (thin rounded bar) or 'box' (tall rounded rectangle). */
  noteShape: 'pill' | 'box';
  /** Max width (px) of one lane in vertical mode; lane block is centered. */
  laneWidth: number;
  showLabels: boolean;
  keyboardHints: boolean;
  /** Per-pad color overrides from Settings. Scene rebuilds when this ref changes. */
  padColors: Record<string, string>;
}

const BG = 0x0b0e14;
const LANE_A = 0x11151f;
const LANE_B = 0x0d1119;
const HIT_COLOR = 0xe8f6ff;

/** Judgment → FX color, matched to the HUD popup palette in PlayView. */
const J_COLORS: Record<Judgment, number> = {
  PERFECT: 0x7ce7ff, // cyan
  GOOD: 0x34d399, // green
  EARLY: 0xfbbf24, // amber
  LATE: 0xf59e0b, // deep amber
  MISS: 0xf87171, // red
};

const hexNum = (hex: string) => parseInt(hex.slice(1), 16);

interface Particle {
  g: Graphics;
  vx: number;
  vy: number;
  /** Per-particle gravity (px/frame²); 0 = floats. */
  grav: number;
  life: number;
  maxLife: number;
}

export default function DrumVisualizer({
  sessionRef,
  sessionVersion,
  layout,
  scrollSpeed,
  noteSize,
  noteShape,
  laneWidth,
  showLabels,
  keyboardHints,
  padColors,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Snapshot the effective pad list for the lifetime of this Pixi Application.
    // The effect deps below include padColors, so any change tears this down
    // and rebuilds with the fresh colors — same cadence as a layout switch.
    const VISUAL_PADS = getEffectivePads(padColors);

    let destroyed = false;
    const app = new Application();
    const flashes = new Map<string, number>(); // padId → flash intensity 0..1
    const unsubHit = midiService.onHit((hit) => {
      if (hit.padId) flashes.set(hit.padId, 1);
    });

    // Reverse keyboard map for pad hints (padId → key label)
    const keyForPad: Record<string, string> = {};
    for (const [code, pad] of Object.entries(KEYBOARD_TO_PAD)) {
      keyForPad[pad] = code.replace('Key', '').replace('Space', '␣');
    }

    (async () => {
      await app.init({
        background: BG,
        resizeTo: host,
        antialias: true,
        resolution: Math.min(2, window.devicePixelRatio || 1),
        autoDensity: true,
      });
      if (destroyed) {
        app.destroy(true);
        return;
      }
      host.appendChild(app.canvas);

      // Layers, back → front
      const laneLayer = new Container();
      const gridLayer = new Container();
      const loopLayer = new Graphics();
      const noteLayer = new Container();
      const hitLayer = new Graphics();
      const fxLayer = new Container();
      const padLayer = new Container();
      app.stage.addChild(laneLayer, gridLayer, loopLayer, noteLayer, hitLayer, fxLayer, padLayer);

      const lanes = VISUAL_PADS; // ordered
      const laneIndex = new Map(lanes.map((p, i) => [p.id, i]));

      // ── Static-ish geometry (rebuilt on resize) ────────────────────────────
      const laneBgs: Graphics[] = [];
      const laneLabels: Text[] = [];
      const pads: { g: Graphics; ring: Graphics; label: Text; hint: Text; padId: string }[] = [];
      const gridG = new Graphics();
      gridLayer.addChild(gridG);

      const labelStyle = new TextStyle({
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: 12,
        fontWeight: '700',
        fill: 0xcfd8e3,
        letterSpacing: 1,
      });
      const hintStyle = new TextStyle({
        fontFamily: 'Inter, sans-serif',
        fontSize: 10,
        fill: 0x5c6a7d,
      });

      for (const pad of lanes) {
        const bg = new Graphics();
        laneLayer.addChild(bg);
        laneBgs.push(bg);

        const lbl = new Text({ text: pad.shortLabel, style: labelStyle });
        lbl.anchor.set(0.5);
        laneLayer.addChild(lbl);
        laneLabels.push(lbl);

        const g = new Graphics();
        const ring = new Graphics();
        const label = new Text({ text: pad.label, style: labelStyle });
        label.anchor.set(0.5);
        const hint = new Text({ text: keyForPad[pad.id] ?? '', style: hintStyle });
        hint.anchor.set(0.5);
        g.eventMode = 'static';
        g.cursor = 'pointer';
        g.on('pointerdown', () => {
          if (midiService.learnTargetPadId) {
            // Clicking a pad while Learn is armed re-targets learning to it.
            midiService.startLearn(pad.id);
          } else {
            midiService.triggerPad(pad.id, 0.85);
          }
        });
        padLayer.addChild(ring, g, label, hint);
        pads.push({ g, ring, label, hint, padId: pad.id });
      }

      // ── Note sprite pool ───────────────────────────────────────────────────
      const noteSprites = new Map<number, { g: Graphics; state: string }>();
      const freeNotes: Graphics[] = [];
      const exploded = new Set<number>();
      const particles: Particle[] = [];
      const freeParticles: Graphics[] = [];

      const acquireNote = () => {
        const g = freeNotes.pop() ?? new Graphics();
        noteLayer.addChild(g);
        g.visible = true;
        return g;
      };
      const releaseNote = (idx: number) => {
        const s = noteSprites.get(idx);
        if (!s) return;
        noteSprites.delete(idx);
        s.g.visible = false;
        noteLayer.removeChild(s.g);
        freeNotes.push(s.g);
      };

      // ── Hit / miss FX ──────────────────────────────────────────────────────
      // Each judgment has a distinct signature at the hit line so accuracy is
      // readable at a glance without the HUD:
      //   PERFECT — cyan double-ring shockwave + white flash + big spark burst
      //   GOOD    — green ring + modest burst
      //   EARLY   — amber burst + chevron drifting toward the incoming notes
      //   LATE    — deep-amber burst + chevron drifting past the line
      //   MISS    — red 'thud' bar on the hit line + sinking embers (plus the ✕)
      interface Ring { g: Graphics; life: number; maxLife: number; maxR: number; lw: number; color: number }
      const rings: Ring[] = [];
      const freeRings: Graphics[] = [];

      const spawnRing = (x: number, y: number, color: number, maxR: number, lw: number, maxLife: number) => {
        const g = freeRings.pop() ?? new Graphics();
        g.position.set(x, y);
        g.alpha = 1;
        fxLayer.addChild(g);
        rings.push({ g, life: 0, maxLife, maxR, lw, color });
      };

      const spawnParticle = (
        x: number, y: number, r: number, color: number,
        vx: number, vy: number, grav: number, maxLife: number,
        draw?: (g: Graphics) => void,
      ) => {
        const g = freeParticles.pop() ?? new Graphics();
        g.clear();
        g.rotation = 0;
        if (draw) draw(g);
        else g.circle(0, 0, r).fill(color);
        g.position.set(x, y);
        g.alpha = 1;
        fxLayer.addChild(g);
        particles.push({ g, vx, vy, grav, life: 0, maxLife });
      };

      /** Radial particle burst; (bx, by) adds a directional drift to every particle. */
      const burst = (x: number, y: number, color: number, n: number, speed: number, bx = 0, by = 0, sparkChance = 0.3) => {
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = speed * (0.5 + Math.random());
          spawnParticle(
            x, y, 1.5 + Math.random() * 3,
            Math.random() < sparkChance ? 0xffffff : color,
            Math.cos(a) * sp + bx, Math.sin(a) * sp + by,
            0.06, 26 + Math.random() * 14,
          );
        }
      };

      /** Small '^' arrow that drifts along (dx, dy) — the direction the timing was off. */
      const chevron = (x: number, y: number, color: number, dx: number, dy: number) => {
        spawnParticle(x, y, 0, color, dx * 1.7, dy * 1.7, 0, 32, (g) => {
          g.moveTo(-7, 5).lineTo(0, -5).lineTo(7, 5).stroke({ width: 3, color, alpha: 0.95 });
          g.rotation = Math.atan2(dy, dx) + Math.PI / 2;
        });
      };

      /**
       * Hit FX at (x, y). (ux, uy) is the unit vector pointing from the hit
       * line toward the incoming notes — (0, −1) in vertical, (1, 0) in
       * horizontal — used to aim EARLY/LATE cues.
       */
      const spawnHitFx = (x: number, y: number, judgment: Judgment | undefined, span: number, ux: number, uy: number) => {
        switch (judgment) {
          case 'PERFECT': {
            const c = J_COLORS.PERFECT;
            spawnRing(x, y, c, span * 0.46, 3.5, 24);
            spawnRing(x, y, 0xffffff, span * 0.28, 2, 16);
            spawnParticle(x, y, 9, 0xffffff, 0, 0, 0, 7); // instant flash
            burst(x, y, c, 18, 3.8, 0, 0, 0.45);
            break;
          }
          case 'GOOD': {
            const c = J_COLORS.GOOD;
            spawnRing(x, y, c, span * 0.3, 2.5, 20);
            burst(x, y, c, 10, 2.6);
            break;
          }
          case 'EARLY':
          case 'LATE': {
            const early = judgment === 'EARLY';
            const c = early ? J_COLORS.EARLY : J_COLORS.LATE;
            // EARLY: note hadn't reached the line yet → cue points where it
            // came from. LATE: note had passed → cue points the other way.
            const dx = early ? ux : -ux;
            const dy = early ? uy : -uy;
            burst(x, y, c, 8, 2.2, dx * 1.4, dy * 1.4, 0.15);
            chevron(x + dx * 12, y + dy * 12, c, dx, dy);
            break;
          }
          default:
            burst(x, y, 0xffffff, 8, 2.2);
        }
      };

      /** Miss FX: dull red bar flash across the lane on the hit line + sinking embers. */
      const spawnMissFx = (x: number, y: number, span: number, verticalMode: boolean) => {
        const c = J_COLORS.MISS;
        const bw = verticalMode ? span * 0.8 : 5;
        const bh = verticalMode ? 5 : span * 0.8;
        spawnParticle(x, y, 0, c, 0, 0, 0, 12, (g) => {
          g.roundRect(-bw / 2, -bh / 2, bw, bh, 2).fill({ color: c, alpha: 0.55 });
        });
        for (let i = 0; i < 5; i++) {
          spawnParticle(
            x + (Math.random() - 0.5) * span * 0.4, y, 1 + Math.random() * 2, c,
            (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.6,
            0.03, 30 + Math.random() * 12,
          );
        }
      };

      // ── Per-frame render ───────────────────────────────────────────────────
      let lastW = -1;
      let lastH = -1;
      const PPS_BASE = 260;

      const render = () => {
        const session = sessionRef.current;
        const w = app.screen.width;
        const h = app.screen.height;
        const vertical = layout === 'vertical';
        const pps = PPS_BASE * scrollSpeed;

        // geometry
        // Vertical: cap each lane's width and center the lane block, so on wide
        // screens the columns stay close together instead of spreading out.
        const laneSpan = vertical ? Math.min(laneWidth, w / lanes.length) : (h - 20) / lanes.length;
        const laneOffset = vertical ? (w - laneSpan * lanes.length) / 2 : 0;
        const padSize = vertical ? Math.min(84, laneSpan * 0.82) : 64;
        const hitPos = vertical ? h - padSize - 34 : 150;

        if (w !== lastW || h !== lastH) {
          lastW = w;
          lastH = h;
          laneBgs.forEach((bg, i) => {
            bg.clear();
            if (vertical) {
              const x = laneOffset + i * laneSpan;
              bg.rect(x, 0, laneSpan, h).fill(i % 2 ? LANE_A : LANE_B);
              bg.rect(x, 0, 1, h).fill(0x1c2330);
              // close off the right edge of the last lane
              if (i === lanes.length - 1) bg.rect(x + laneSpan - 1, 0, 1, h).fill(0x1c2330);
            } else {
              bg.rect(0, 10 + i * laneSpan, w, laneSpan).fill(i % 2 ? LANE_A : LANE_B);
              bg.rect(0, 10 + i * laneSpan, w, 1).fill(0x1c2330);
            }
          });
          laneLabels.forEach((lbl, i) => {
            lbl.visible = showLabels && !vertical;
            lbl.position.set(40, 10 + i * laneSpan + laneSpan / 2 - 18);
          });
        }

        const now = session ? session.getTime() : 0;

        // lane time window
        const aheadSec = (vertical ? hitPos : w - hitPos) / pps + 0.2;
        const behindSec = (vertical ? h - hitPos : hitPos) / pps + 0.4;

        // position helper: signed distance from hit line in px
        const laneCenter = (li: number) =>
          vertical ? laneOffset + li * laneSpan + laneSpan / 2 : 10 + li * laneSpan + laneSpan / 2;

        // ── loop region shading ──
        loopLayer.clear();
        if (session?.loop) {
          const { start, end } = session.loop;
          const d1 = (start - now) * pps;
          const d2 = (end - now) * pps;
          if (vertical) {
            const y1 = hitPos - d2;
            const y2 = hitPos - d1;
            loopLayer
              .rect(laneOffset, Math.max(0, y1), laneSpan * lanes.length, Math.min(h, y2) - Math.max(0, y1))
              .fill({ color: 0x35d0e8, alpha: 0.05 });
          } else {
            const x1 = hitPos + d1;
            const x2 = hitPos + d2;
            loopLayer.rect(Math.max(0, x1), 0, Math.min(w, x2) - Math.max(0, x1), h).fill({ color: 0x35d0e8, alpha: 0.05 });
          }
        }

        // ── beat / bar grid ──
        gridG.clear();
        if (session && session.lesson) {
          const beat = session.beatDuration;
          const bpb = session.beatsPerBar;
          const firstBeat = Math.floor((now - behindSec) / beat);
          const lastBeat = Math.ceil((now + aheadSec) / beat);
          for (let b = Math.max(0, firstBeat); b <= lastBeat; b++) {
            const t = b * beat;
            if (t > session.duration) break;
            const dist = (t - now) * pps;
            const isBar = b % bpb === 0;
            const alpha = isBar ? 0.16 : 0.06;
            if (vertical) {
              const y = hitPos - dist;
              if (y > -2 && y < h) gridG.rect(laneOffset, y, laneSpan * lanes.length, isBar ? 2 : 1).fill({ color: 0x8aa0b8, alpha });
            } else {
              const x = hitPos + dist;
              if (x > -2 && x < w) gridG.rect(x, 0, isBar ? 2 : 1, h).fill({ color: 0x8aa0b8, alpha });
            }
          }
        }

        // ── notes ──
        const events: ResolvedEvent[] = session?.scoring?.events ?? [];
        // find visible range via binary search (events sorted by time)
        let lo = 0;
        let hi = events.length;
        const minT = now - behindSec;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (events[mid].time < minT) lo = mid + 1;
          else hi = mid;
        }
        const maxT = now + aheadSec;
        const seen = new Set<number>();

        for (let i = lo; i < events.length; i++) {
          const e = events[i];
          if (e.time > maxT) break;
          const li = laneIndex.get(e.padId);
          if (li === undefined) continue;
          seen.add(e.idx);

          let sprite = noteSprites.get(e.idx);
          const stateKey = e.state;
          if (!sprite || sprite.state !== stateKey) {
            if (!sprite) {
              sprite = { g: acquireNote(), state: '' };
              noteSprites.set(e.idx, sprite);
            }
            sprite.state = stateKey;
            const pad = VISUAL_PADS[li];
            const color = hexNum(pad.color);
            const g = sprite.g;
            g.clear();
            g.alpha = 1;
            const size = 0.55 + e.velocity * 0.45; // velocity → size & opacity
            if (e.state === 'pending') {
              // 'box' = bigger, chunkier notes that are easier for kids to see.
              const boxy = noteShape === 'box';
              if (vertical) {
                const nw = Math.min(laneSpan * 0.92, laneSpan * (boxy ? 0.8 : 0.62) * size * noteSize);
                const nh = ((boxy ? 30 : 13) + e.velocity * 9) * noteSize;
                const r = boxy ? Math.min(8, nh / 3) : nh / 2;
                g.roundRect(-nw / 2, -nh / 2, nw, nh, r).fill({ color, alpha: 0.35 + e.velocity * 0.5 });
                g.roundRect(-nw / 2, -nh / 2, nw, nh, r).stroke({ width: boxy ? 2 : 1.5, color, alpha: 0.9 });
              } else {
                const nh = Math.min(laneSpan * 0.92, laneSpan * (boxy ? 0.75 : 0.55) * size * noteSize);
                const nw = ((boxy ? 30 : 13) + e.velocity * 9) * noteSize;
                const r = boxy ? Math.min(8, nw / 3) : nw / 2;
                g.roundRect(-nw / 2, -nh / 2, nw, nh, r).fill({ color, alpha: 0.35 + e.velocity * 0.5 });
                g.roundRect(-nw / 2, -nh / 2, nw, nh, r).stroke({ width: boxy ? 2 : 1.5, color, alpha: 0.9 });
              }
            } else if (e.state === 'missed') {
              const r = 9;
              g.moveTo(-r, -r).lineTo(r, r).moveTo(r, -r).lineTo(-r, r).stroke({ width: 3, color: 0xff4455, alpha: 0.9 });
            } else {
              // hit → explode once, then the sprite stays hidden
              g.clear();
            }
          }

          if ((e.state === 'hit' || e.state === 'missed') && !exploded.has(e.idx)) {
            exploded.add(e.idx);
            const x = vertical ? laneCenter(li) : hitPos;
            const y = vertical ? hitPos : laneCenter(li);
            if (e.state === 'hit') {
              // Unit vector from the hit line toward incoming notes.
              const ux = vertical ? 0 : 1;
              const uy = vertical ? -1 : 0;
              spawnHitFx(x, y, e.judgment, laneSpan, ux, uy);
            } else {
              spawnMissFx(x, y, laneSpan, vertical);
            }
          }

          const dist = (e.time - now) * pps;
          if (vertical) sprite.g.position.set(laneCenter(li), hitPos - dist);
          else sprite.g.position.set(hitPos + dist, laneCenter(li));
          if (e.state === 'missed') sprite.g.alpha = Math.max(0, 1 - (now - e.time) / 0.8);
          if (e.state === 'hit') sprite.g.visible = false;
        }

        // recycle sprites that scrolled out of the window
        for (const idx of [...noteSprites.keys()]) {
          if (!seen.has(idx)) {
            releaseNote(idx);
            exploded.delete(idx);
          }
        }

        // ── hit line (the signature glow) ──
        hitLayer.clear();
        const beatDur = session?.beatDuration || 0.5;
        const beatPhase = ((now % beatDur) + beatDur) % beatDur; // safe for negative count-in time
        const pulse = 0.55 + 0.45 * Math.max(0, Math.sin((beatPhase / beatDur) * Math.PI));
        if (vertical) {
          const bw = laneSpan * lanes.length;
          hitLayer.rect(laneOffset, hitPos - 14, bw, 28).fill({ color: HIT_COLOR, alpha: 0.035 });
          hitLayer.rect(laneOffset, hitPos - 1.5, bw, 3).fill({ color: HIT_COLOR, alpha: 0.28 + 0.2 * pulse });
        } else {
          hitLayer.rect(hitPos - 14, 0, 28, h).fill({ color: HIT_COLOR, alpha: 0.035 });
          hitLayer.rect(hitPos - 1.5, 0, 3, h).fill({ color: HIT_COLOR, alpha: 0.28 + 0.2 * pulse });
        }

        // ── particles ──
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life++;
          p.g.x += p.vx;
          p.g.y += p.vy;
          p.vy += p.grav;
          p.vx *= 0.97;
          p.g.alpha = 1 - p.life / p.maxLife;
          if (p.life >= p.maxLife) {
            fxLayer.removeChild(p.g);
            freeParticles.push(p.g);
            particles.splice(i, 1);
          }
        }

        // ── expanding shockwave rings ──
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i];
          r.life++;
          const t = r.life / r.maxLife;
          const ease = 1 - (1 - t) * (1 - t); // ease-out
          r.g.clear();
          r.g.circle(0, 0, r.maxR * ease).stroke({
            width: Math.max(0.5, r.lw * (1 - t)),
            color: r.color,
            alpha: 1 - t,
          });
          if (r.life >= r.maxLife) {
            r.g.clear();
            fxLayer.removeChild(r.g);
            freeRings.push(r.g);
            rings.splice(i, 1);
          }
        }

        // ── pads ──
        pads.forEach((pad, i) => {
          const li = laneIndex.get(pad.padId)!;
          const flash = flashes.get(pad.padId) ?? 0;
          if (flash > 0) flashes.set(pad.padId, Math.max(0, flash - 0.07));
          const learning = midiService.learnTargetPadId === pad.padId;
          const learnPulse = learning ? 0.5 + 0.5 * Math.sin(performance.now() / 180) : 0;
          const color = hexNum(VISUAL_PADS[li].color);

          const cx = vertical ? laneCenter(li) : hitPos - padSize / 2 - 26;
          const cy = vertical ? h - padSize / 2 - 14 : laneCenter(li);
          const half = padSize / 2;

          pad.g.clear();
          pad.g
            .roundRect(cx - half, cy - half, padSize, padSize, 14)
            .fill({ color: 0x161b26 })
            .stroke({ width: 2, color, alpha: 0.55 + flash * 0.45 + learnPulse * 0.4 });
          if (flash > 0) {
            pad.g.roundRect(cx - half, cy - half, padSize, padSize, 14).fill({ color, alpha: flash * 0.45 });
          }
          pad.ring.clear();
          if (learning) {
            pad.ring
              .roundRect(cx - half - 5, cy - half - 5, padSize + 10, padSize + 10, 18)
              .stroke({ width: 2, color: 0xffffff, alpha: 0.3 + learnPulse * 0.6 });
          }
          pad.label.visible = showLabels;
          pad.label.position.set(cx, cy - 6);
          pad.hint.visible = keyboardHints;
          pad.hint.text = keyForPad[pad.padId] ?? '';
          pad.hint.position.set(cx, cy + 14);
        });
      };

      app.ticker.add(render);
    })();

    return () => {
      destroyed = true;
      unsubHit();
      try {
        app.destroy(true, { children: true });
      } catch {
        /* app may not have finished init */
      }
    };
    // Rebuild the whole scene on layout/lesson/speed/color changes — these are rare.
  }, [layout, scrollSpeed, noteSize, noteShape, laneWidth, showLabels, keyboardHints, sessionVersion, sessionRef, padColors]);

  return <div ref={hostRef} className="absolute inset-0" />;
}