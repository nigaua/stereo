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
  const [copiedKey, setCopiedKey] = useState<'app' | 'staff' | null>(null);

  const normalizedBase = (baseUrl.trim() || defaultBaseUrl).replace(/\/+$/, '');
  const clientUrl = `${normalizedBase}/app`;
  const staffUrl = `${normalizedBase}/staff`;

  const handleCopy = async (key: 'app' | 'staff', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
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

      <main className="relative w-full max-w-4xl space-y-6">
        <header className="text-center space-y-2">
          <div className="inline-flex items-center rounded-full border border-white/14 bg-[#171E2E] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-blue-300 uppercase">
            NIBIRU FESTIVAL • SETROUTE LIVE QR
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-white">
            Scanează QR-ul potrivit pentru Client sau Venue Manager
          </h1>
          <p className="text-sm text-night-secondary">
            Ambele telefoane se sincronizează instant prin Server-Sent Events
            (fără refresh manual).
          </p>
        </header>

        {/* Dual Side-by-Side QR Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* QR #1: Client (/app) */}
          <section className="rounded-[28px] border border-white/12 bg-[#101522] p-6 shadow-2xl flex flex-col items-center text-center">
            <span className="inline-flex items-center rounded-full border border-sky-400/35 bg-sky-500/14 px-3 py-1 font-mono text-[11px] font-semibold text-sky-300 uppercase">
              QR #1 • CLIENT
            </span>
            <h2 className="mt-3 text-lg font-bold tracking-[-0.02em] text-white">
              Client — Fă-ți programul &amp; ruta în Nibiru
            </h2>

            <div className="mt-5 rounded-3xl bg-white p-4 shadow-[0_18px_48px_rgba(0,0,0,0.55)]">
              <QRCodeSVG
                value={clientUrl}
                size={220}
                bgColor="#FFFFFF"
                fgColor="#080A10"
                level="M"
                marginSize={1}
              />
            </div>

            <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-[#080A10] px-3 py-1.5">
              <code
                id="qr-client-url"
                className="font-mono text-xs text-sky-300 truncate"
              >
                {clientUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('app', clientUrl)}
                aria-label="Copiază link-ul Client"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-night-secondary hover:text-white cursor-pointer"
              >
                {copiedKey === 'app' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <a
              href="/app"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-night-secondary hover:text-white"
            >
              <span>Deschide /app direct</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </section>

          {/* QR #2: Venue Manager (/staff) */}
          <section className="rounded-[28px] border border-white/12 bg-[#101522] p-6 shadow-2xl flex flex-col items-center text-center">
            <span className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/14 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300 uppercase">
              QR #2 • VENUE MANAGER
            </span>
            <h2 className="mt-3 text-lg font-bold tracking-[-0.02em] text-white">
              Venue Manager — Panou Locații &amp; Coadă Live
            </h2>

            <div className="mt-5 rounded-3xl bg-white p-4 shadow-[0_18px_48px_rgba(0,0,0,0.55)]">
              <QRCodeSVG
                value={staffUrl}
                size={220}
                bgColor="#FFFFFF"
                fgColor="#080A10"
                level="M"
                marginSize={1}
              />
            </div>

            <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-[#080A10] px-3 py-1.5">
              <code
                id="qr-staff-url"
                className="font-mono text-xs text-emerald-300 truncate"
              >
                {staffUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('staff', staffUrl)}
                aria-label="Copiază link-ul Venue Manager"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-night-secondary hover:text-white cursor-pointer"
              >
                {copiedKey === 'staff' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <a
              href="/staff"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-night-secondary hover:text-white"
            >
              <span>Deschide /staff direct</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </section>
        </div>

        {/* Shared Editable Base URL Input (for local LAN or tunnel URL) */}
        <section className="rounded-2xl border border-white/12 bg-[#101522] p-4 sm:p-5">
          <label
            htmlFor="qr-base-url-input"
            className="block text-xs font-medium text-night-secondary"
          >
            URL bază (IP local automat sau lipește link-ul de tunel ex.
            https://xxxx.lhr.life / trycloudflare)
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="qr-base-url-input"
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://192.168.x.x:3000 sau https://xxxx.lhr.life"
              className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-white/14 bg-[#080A10] px-3.5 font-mono text-xs text-white placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
            />
            <button
              type="button"
              id="qr-reset-url-btn"
              onClick={() => setBaseUrl(defaultBaseUrl)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-[#171E2E] px-3.5 text-xs font-semibold text-white hover:bg-[#1E273B] active:scale-[0.97] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
