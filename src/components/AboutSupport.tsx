import { useState } from 'react';

/**
 * AboutSupport — "About / Donate" panel for MidiBeats.
 *
 * Drop into src/components/ and render it from your Settings screen or a
 * header button:
 *
 *   const [aboutOpen, setAboutOpen] = useState(false);
 *   <button onClick={() => setAboutOpen(true)}>About</button>
 *   <AboutSupport open={aboutOpen} onClose={() => setAboutOpen(false)} />
 *
 * Fill in the two constants below before shipping.
 */

const NOSTR_NPUB = 'npub19dfd7w8zxfdfywqmqxpt92wq6tx4p0mvfqv6yuyg0cv9d7duj4uskuccks'; // ← your Nostr public key
const LIGHTNING_ADDRESS = 's@primal.net'; // ← your Lightning address (donations)
function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — user can select manually */
    }
  };
  return (
    <div className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase tracking-wider text-white/40">{label}</div>
        <div className="truncate font-mono text-xs text-white/80">{value}</div>
      </div>
      <button
        onClick={copy}
        className="shrink-0 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80 transition hover:bg-white/20"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export default function AboutSupport({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="About MidiBeats"
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#0b0e14] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="font-['Space_Grotesk'] text-xl font-700 font-bold text-white">
              About MidiBeats
            </h2>
            <p className="mt-1 text-sm text-white/60">
              Built by one person who wanted a low-latency way to learn real
              drums with any USB MIDI kit — no subscriptions, no cloud, your
              lessons stay on your device.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* Donate */}
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/40">
          Enjoying it? Donations keep the project alive ⚡
        </h3>
        <div className="mb-5 space-y-2">
          <CopyField label="Lightning address" value={LIGHTNING_ADDRESS} />
        </div>

        {/* Contact */}
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/40">
          Feature requests &amp; support
        </h3>
        <p className="mb-2 text-sm text-white/60">
          Message me on Nostr — feature ideas, bug reports, or just to say the
          hi-hat timing feels off:
        </p>
        <CopyField label="Nostr" value={NOSTR_NPUB} />

        <p className="mt-5 text-center text-[11px] text-white/30">
          MidiBeats is open source under the MIT License · see LICENSE for terms
        </p>
      </div>
    </div>
  );
}
