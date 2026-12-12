import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink, RotateCcw } from 'lucide-react';

function resolveDefaultBaseUrl(): string {
  if (typeof window === 'undefined') {
    return typeof __LAN_ORIGIN__ === 'string' && __LAN_ORIGIN__
      ? __LAN_ORIGIN__
      : 'http://localhost:3000';
  }
  const hostname = window.location.hostname;
  const isLoopback =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (isLoopback && typeof __LAN_ORIGIN__ === 'string' && __LAN_ORIGIN__) {
    return __LAN_ORIGIN__.replace(/\/+$/, '');
  }
  return window.location.origin.replace(/\/+$/, '');
}

export function EntryQrPage() {
  const defaultBaseUrl = resolveDefaultBaseUrl();
  const [baseUrl, setBaseUrl] = useState<string>(defaultBaseUrl);
  const [copied, setCopied] = useState(false);

  const normalizedBase = (baseUrl.trim() || defaultBaseUrl).replace(/\/+$/, '');
  const targetUrl = `${normalizedBase}/app`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink flex flex-col items-center justify-center px-4 py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.14),transparent_70%)]"
      />

      <main className="relative w-full max-w-lg rounded-[28px] border border-white/12 bg-[#101522] p-6 sm:p-8 shadow-2xl text-center">
        <div className="inline-flex items-center rounded-full border border-white/14 bg-[#171E2E] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-blue-300 uppercase">
          SETROUTE • CHECK-IN LINEUP
        </div>

        <h1 className="mt-4 text-2xl sm:text-[26px] font-bold tracking-[-0.03em] text-white leading-snug">
          NIBIRU • Scanează la intrare — Fă-ți programul
        </h1>
        <p className="mt-2 text-sm text-night-secondary">
          Deschide camera telefonului și alege artiștii pe care nu vrei să îi
          ratezi azi (16:00 – 03:00).
        </p>

        {/* High-Contrast Scannable QR Code */}
        <div className="mt-6 flex justify-center">
          <div className="rounded-3xl bg-white p-5 shadow-[0_18px_48px_rgba(0,0,0,0.55)]">
            <QRCodeSVG
              value={targetUrl}
              size={256}
              bgColor="#FFFFFF"
              fgColor="#080A10"
              level="M"
              marginSize={1}
            />
          </div>
        </div>

        <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-[#080A10] px-3.5 py-2">
          <code
            id="qr-target-url"
            className="font-mono text-xs text-blue-300 truncate"
          >
            {targetUrl}
          </code>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copiază link-ul"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-night-secondary hover:text-white cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Editable Base URL Input (for local LAN or tunnel URL) */}
        <div className="mt-6 border-t border-white/10 pt-5 text-left">
          <label
            htmlFor="qr-base-url-input"
            className="block text-xs font-medium text-night-secondary"
          >
            URL bază (rețea locală sau link tunel ex. trycloudflare / ngrok)
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="qr-base-url-input"
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://192.168.x.x:3000 sau https://xxxx.trycloudflare.com"
              className="min-h-[42px] flex-1 min-w-0 rounded-xl border border-white/14 bg-[#080A10] px-3 font-mono text-xs text-white placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
            />
            <button
              type="button"
              id="qr-reset-url-btn"
              onClick={() => setBaseUrl(defaultBaseUrl)}
              title="Resetează la adresa detectată"
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-[#171E2E] px-3 text-xs font-semibold text-white hover:bg-[#1E273B] active:scale-[0.97] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <div className="mt-3 flex justify-center">
            <a
              href="/app"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-night-secondary hover:text-white transition"
            >
              <span>Deschide /app direct în acest browser</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
