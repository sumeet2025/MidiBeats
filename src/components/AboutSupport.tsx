import { useState } from 'react';

/**
 * AboutSupport — About panel for MidiBeats, matching the standard About
 * used in my other apps: Nostr npub, Follow on Primal QR, and Send a Zap QR.
 */

const NOSTR_NPUB = 'npub19dfd7w8zxfdfywqmqxpt92wq6tx4p0mvfqv6yuyg0cv9d7duj4uskuccks';
const PRIMAL_URL = 'https://primal.net/s';
const LIGHTNING_ADDRESS = 's@primal.net';
const GITHUB_URL = 'https://github.com/sumeet2025/MidiBeats';
const X_URL = 'https://x.com/5um33t';
const X_HANDLE = '@5um33t';

const asset = (file: string) => `${import.meta.env.BASE_URL}${file}`;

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
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="font-['Space_Grotesk'] text-xl font-bold text-white">
              About MidiBeats
            </h2>
            <p className="mt-1 text-sm text-white/60">
              Version 0.1.0 · Made by Sumeet
            </p>
            <p className="mt-2 text-sm text-white/60">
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

        <p className="mb-3 text-sm text-white/70">
          MidiBeats is free and open source. If it helped you practice, please
          consider sending a zap ⚡ to support development.
        </p>
        <p className="mb-4 text-sm">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-300 hover:underline"
          >
            Source code on GitHub
          </a>
        </p>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/40">
          Feedback and feature requests
        </h3>
        <p className="mb-5 text-sm text-white/60">
          Message me on{' '}
          <a href={PRIMAL_URL} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">
            Nostr
          </a>{' '}
          or{' '}
          <a href={X_URL} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">
            X ({X_HANDLE})
          </a>
          .
        </p>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/40">
          Nostr
        </h3>
        <div className="mb-5">
          <CopyField label="Nostr public key" value={NOSTR_NPUB} />
        </div>

        <div className="mb-5 grid grid-cols-2 gap-4">
          <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <img
              src={asset('qr-primal.svg')}
              alt="QR code to follow on Primal"
              className="h-36 w-36 rounded-md bg-white p-1"
            />
            <div className="text-sm font-semibold text-white">Follow on Primal</div>
            <a
              href={PRIMAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-sky-300 hover:underline"
            >
              primal.net/s
            </a>
          </div>
          <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <img
              src={asset('qr-zap.svg')}
              alt="QR code to send a Lightning zap"
              className="h-36 w-36 rounded-md bg-white p-1"
            />
            <div className="text-sm font-semibold text-white">⚡ Send a Zap</div>
            <button
              onClick={() => navigator.clipboard.writeText(LIGHTNING_ADDRESS).catch(() => {})}
              className="text-xs text-sky-300 hover:underline"
              title="Copy Lightning address"
            >
              {LIGHTNING_ADDRESS}
            </button>
          </div>
        </div>

        <p className="text-center text-[11px] text-white/30">
          Open source under the MIT License.
        </p>
      </div>
    </div>
  );
}
