/**
 * components/KitMap.tsx — "Hit anything on your kit, we'll tell you which pad."
 *
 * A stationary SVG drum-kit layout that pulses the corresponding part whenever
 * midiService emits a hit. Rendered inside the MIDI Setup drawer so users can
 * verify their mapping (or an unfamiliar kit's note numbers) at a glance.
 *
 *  • Reads live color overrides from settings.padColors via `getEffectivePads`.
 *  • Subscribes to midiService.onHit — same firehose as scoring / visualizer,
 *    so MIDI, keyboard fallback, and on-screen taps all light the map.
 *  • Pulses are pure rAF-driven CSS opacity/scale; no PixiJS or ticker, so it's
 *    cheap to keep alive in the background drawer.
 *
 * Layout is a plain positioned diagram (viewBox 0..100 in both axes). Each pad
 * lives at a hand-tuned x/y with a semantic shape (circle for cymbals/toms,
 * rounded rect for the snare and kick, wedge for hi-hats). Missing pads
 * degrade gracefully — if the app ever adds/removes a pad, this file doesn't
 * break, it just skips what it doesn't know about.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getEffectivePads, PAD_BY_ID } from '../core/gmDrumMap';
import { midiService, type PadHit } from '../services/MidiService';

/** Position + geometry for one pad in the SVG. All units are % of the viewBox. */
type Piece =
  | { padId: string; kind: 'disc'; cx: number; cy: number; r: number }
  | { padId: string; kind: 'rect'; x: number; y: number; w: number; h: number; rx: number };

/**
 * Fixed, hand-tuned kit layout. Drawn roughly like a drummer's-eye view:
 *  • cymbals up top (crash left, ride right)
 *  • hi-hat on the far left, open hat next to it
 *  • rack toms front-center, floor tom right
 *  • snare front-center-low, kick further front (largest shape)
 */
const KIT_LAYOUT: Piece[] = [
  { padId: 'crash',   kind: 'disc', cx: 22, cy: 22, r: 13 },
  { padId: 'ride',    kind: 'disc', cx: 78, cy: 22, r: 13 },
  { padId: 'hh',      kind: 'disc', cx: 10, cy: 46, r: 8 },
  { padId: 'hh-open', kind: 'disc', cx: 10, cy: 30, r: 7 },
  { padId: 'tom1',    kind: 'disc', cx: 40, cy: 44, r: 9 },
  { padId: 'tom2',    kind: 'disc', cx: 60, cy: 44, r: 9 },
  { padId: 'floor',   kind: 'disc', cx: 88, cy: 58, r: 11 },
  { padId: 'snare',   kind: 'disc', cx: 38, cy: 68, r: 10 },
  { padId: 'kick',    kind: 'rect', x: 55, y: 74, w: 22, h: 16, rx: 4 },
];

/** Time-decayed pulse per pad, indexed by padId. */
type PulseMap = Record<string, number>;

/** SVG piece + a live pulse level 0..1 driving glow + label size. */
function KitPiece({
  piece,
  color,
  label,
  pulse,
}: {
  piece: Piece;
  color: string;
  label: string;
  pulse: number;
}) {
  // Highlight math — everything else is static geometry.
  const glow = 0.35 + pulse * 0.6;
  const stroke = pulse > 0.05 ? color : '#38445e';
  const strokeWidth = 0.6 + pulse * 1.4;
  const labelOpacity = 0.55 + pulse * 0.45;

  const centerX =
    piece.kind === 'disc' ? piece.cx : piece.x + piece.w / 2;
  const centerY =
    piece.kind === 'disc' ? piece.cy : piece.y + piece.h / 2;

  return (
    <g style={{ transition: 'opacity 120ms' }}>
      {/* soft outer glow (only visible mid-pulse) */}
      {pulse > 0.02 && piece.kind === 'disc' && (
        <circle
          cx={piece.cx}
          cy={piece.cy}
          r={piece.r + 2 + pulse * 3}
          fill={color}
          opacity={pulse * 0.25}
        />
      )}
      {pulse > 0.02 && piece.kind === 'rect' && (
        <rect
          x={piece.x - pulse * 2}
          y={piece.y - pulse * 2}
          width={piece.w + pulse * 4}
          height={piece.h + pulse * 4}
          rx={piece.rx + 1}
          fill={color}
          opacity={pulse * 0.25}
        />
      )}

      {/* body */}
      {piece.kind === 'disc' ? (
        <circle
          cx={piece.cx}
          cy={piece.cy}
          r={piece.r}
          fill={color}
          fillOpacity={glow}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      ) : (
        <rect
          x={piece.x}
          y={piece.y}
          width={piece.w}
          height={piece.h}
          rx={piece.rx}
          fill={color}
          fillOpacity={glow}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      )}

      {/* label */}
      <text
        x={centerX}
        y={centerY + 0.6}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={3.2}
        fontWeight={700}
        fill="#0b0e14"
        opacity={labelOpacity}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        {label}
      </text>
    </g>
  );
}

export default function KitMap({ padColors }: { padColors: Record<string, string> }) {
  const [lastHit, setLastHit] = useState<PadHit | null>(null);
  const pulsesRef = useRef<PulseMap>({});
  const [, forceRender] = useState(0);
  const rafRef = useRef<number | null>(null);

  // Subscribe to the same hit stream everyone else uses.
  useEffect(() => {
    return midiService.onHit((hit) => {
      setLastHit(hit);
      if (hit.padId) {
        pulsesRef.current = { ...pulsesRef.current, [hit.padId]: 1 };
        ensureRafLoop();
      }
    });
    // ensureRafLoop is stable via ref; not adding to deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pulse decay: only runs while something is glowing, sleeps otherwise.
  const ensureRafLoop = () => {
    if (rafRef.current != null) return;
    const tick = () => {
      const next: PulseMap = {};
      let anyAlive = false;
      for (const [id, v] of Object.entries(pulsesRef.current)) {
        const nv = v - 0.05; // ~300 ms decay at 60 fps
        if (nv > 0) {
          next[id] = nv;
          anyAlive = true;
        }
      }
      pulsesRef.current = next;
      forceRender((n) => n + 1);
      if (anyAlive) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // Cancel any in-flight rAF on unmount so a hidden drawer isn't ticking.
  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const pads = useMemo(() => getEffectivePads(padColors), [padColors]);
  const padById = useMemo(
    () => Object.fromEntries(pads.map((p) => [p.id, p])),
    [pads],
  );

  const lastHitPad = lastHit?.padId ? PAD_BY_ID[lastHit.padId] : null;
  const lastHitColor =
    lastHit?.padId && padById[lastHit.padId] ? padById[lastHit.padId].color : '#f87171';

  return (
    <div className="space-y-3">
      {/* ── SVG kit ── */}
      <div className="rounded-lg border border-line bg-panel-2 p-3">
        <svg
          viewBox="0 0 100 92"
          role="img"
          aria-label="Drum kit map — the piece you hit will light up"
          className="block h-auto w-full"
        >
          {KIT_LAYOUT.map((piece) => {
            const pad = padById[piece.padId];
            if (!pad) return null;
            const pulse = pulsesRef.current[piece.padId] ?? 0;
            return (
              <KitPiece
                key={piece.padId}
                piece={piece}
                color={pad.color}
                label={pad.shortLabel}
                pulse={pulse}
              />
            );
          })}
        </svg>
      </div>

      {/* ── Large readout ── */}
      <div
        className="rounded-lg border px-4 py-3"
        style={{
          borderColor: lastHit?.padId ? `${lastHitColor}55` : '#242a3a',
          background: lastHit?.padId ? `${lastHitColor}0d` : 'transparent',
        }}
      >
        {!lastHit ? (
          <p className="text-sm text-ink-dim">
            Hit any pad on your kit (or press a key) — the matching piece lights up here.
          </p>
        ) : lastHit.padId && lastHitPad ? (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <div
              className="font-display text-2xl font-bold leading-none"
              style={{ color: lastHitColor }}
            >
              {lastHitPad.label}
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px] text-ink-dim">
              <span className="rounded bg-panel-2 px-2 py-0.5">note {lastHit.midiNote}</span>
              <span className="rounded bg-panel-2 px-2 py-0.5">
                vel {(lastHit.velocity * 127).toFixed(0)}
              </span>
              <span className="rounded bg-panel-2 px-2 py-0.5">ch {lastHit.channel + 1}</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <div className="font-display text-2xl font-bold leading-none text-bad">
              Unmapped
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px] text-ink-dim">
              <span className="rounded bg-panel-2 px-2 py-0.5">note {lastHit.midiNote}</span>
              <span className="rounded bg-panel-2 px-2 py-0.5">
                vel {(lastHit.velocity * 127).toFixed(0)}
              </span>
              <span className="rounded bg-panel-2 px-2 py-0.5">ch {lastHit.channel + 1}</span>
              <span className="text-ink-dim/70">— use MIDI Learn below to bind it.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
