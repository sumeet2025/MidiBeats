/**
 * components/ui.tsx — Tiny in-house component kit (shadcn/ui-flavored).
 *
 * We deliberately hand-roll these instead of pulling the shadcn CLI + Radix:
 * fewer deps, smaller bundle, and every element matches the DrumLearning
 * palette exactly. The API mirrors shadcn conventions so swapping later is
 * mechanical.
 */
import React, { useEffect } from 'react';

type BtnVariant = 'primary' | 'ghost' | 'outline' | 'danger';

export function Button({
  variant = 'outline',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium ' +
    'transition-colors duration-150 select-none disabled:opacity-40 disabled:pointer-events-none ' +
    'focus-visible:outline-2 focus-visible:outline-accent cursor-pointer';
  const variants: Record<BtnVariant, string> = {
    primary: 'bg-accent text-[#06121c] hover:bg-[#6fd0ff] font-semibold',
    ghost: 'text-ink-dim hover:text-ink hover:bg-white/5',
    outline: 'border border-line text-ink hover:border-[#38445e] hover:bg-white/[0.03]',
    danger: 'border border-[#5b2530] text-bad hover:bg-[#f8717115]',
  };
  return <button className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 cursor-pointer ${
        checked ? 'bg-accent' : 'bg-[#2a3245]'
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-150 ${
          checked ? 'translate-x-[22px]' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  label: string;
}) {
  return (
    <label className="block">
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="text-ink-dim">{label}</span>
        <span className="font-mono text-xs text-ink">{format ? format(value) : value}</span>
      </div>
      <input
        type="range"
        className="w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function Select({
  value,
  onChange,
  options,
  className = '',
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-ink outline-none focus:border-accent cursor-pointer ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Right-side sliding drawer used for Settings and MIDI Setup. */
export function Drawer({
  open,
  onClose,
  title,
  children,
  width = 'max-w-md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <aside
        className={`absolute right-0 top-0 h-full w-full ${width} overflow-y-auto border-l border-line bg-panel p-5 shadow-2xl dl-fade-up`}
        role="dialog"
        aria-label={title}
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        {children}
      </aside>
    </div>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-3 mt-7 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim first:mt-0">
      {children}
    </h3>
  );
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-panel ${className}`}>{children}</div>
  );
}
