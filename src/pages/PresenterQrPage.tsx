import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Radio,
  RotateCcw,
  Smartphone,
  Tablet,
  Wifi,
} from 'lucide-react';
import { minutesToHHMM } from '@/shared/types';
import { apiGetNetworkInfo, navigateTo, useFestivalSnapshot } from '@/api/client';
import { cn } from '@/lib/cn';

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isLocalhostHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function PresenterQrPage() {
  const { snapshot, connected } = useFestivalSnapshot();

  const browserIsLocalhost =
    typeof window !== 'undefined' ? isLocalhostHost(window.location.hostname) : true;
  const browserOrigin =
    typeof window !== 'undefined' ? stripTrailingSlash(window.location.origin) : '';

  const [detectedLanOrigin, setDetectedLanOrigin] = useState<string>('');
  const [networkPort, setNetworkPort] = useState<number>(3000);
  const [ipv4List, setIpv4List] = useState<string[]>([]);
  const [baseUrlInput, setBaseUrlInput] = useState<string>(() =>
    browserIsLocalhost ? '' : browserOrigin,
  );
  const [userEdited, setUserEdited] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'fan' | 'staff' | null>(null);

  // Fetch /api/network-info on mount for LAN IPv4 auto-detection
  useEffect(() => {
    let active = true;
    void apiGetNetworkInfo()
      .then((info) => {
        if (!active) return;
        const cleanLan = stripTrailingSlash(info.lanOrigin);
        setDetectedLanOrigin(cleanLan);
        setNetworkPort(info.port);
        setIpv4List(info.ipv4Addresses ?? []);
        if (browserIsLocalhost) {
          setBaseUrlInput((prev) => (prev ? prev : cleanLan));
        }
      })
      .catch(() => {
        if (!active) return;
        if (browserIsLocalhost) {
          setBaseUrlInput((prev) => (prev ? prev : browserOrigin));
        }
      });
    return () => {
      active = false;
    };
  }, [browserIsLocalhost, browserOrigin]);

  // Also hydrate from snapshot.lanOrigin when running on localhost and not manually edited
  useEffect(() => {
    if (!snapshot?.lanOrigin) return;
    const cleanSnapshotLan = stripTrailingSlash(snapshot.lanOrigin);
    if (!detectedLanOrigin) {
      setDetectedLanOrigin(cleanSnapshotLan);
    }
    if (browserIsLocalhost && !userEdited) {
      setBaseUrlInput(cleanSnapshotLan);
    }
  }, [snapshot?.lanOrigin, detectedLanOrigin, browserIsLocalhost, userEdited]);

  const effectiveBaseUrl =
    stripTrailingSlash(baseUrlInput) ||
    detectedLanOrigin ||
    (snapshot?.lanOrigin ? stripTrailingSlash(snapshot.lanOrigin) : '') ||
    browserOrigin;

  const fanUrl = `${effectiveBaseUrl}/app`;
  const staffUrl = `${effectiveBaseUrl}/staff`;

  const stillLocalhost =
    effectiveBaseUrl.includes('://localhost') ||
    effectiveBaseUrl.includes('://127.0.0.1');

  const handleResetToLan = () => {
    const target =
      detectedLanOrigin ||
      (snapshot?.lanOrigin ? stripTrailingSlash(snapshot.lanOrigin) : '') ||
      browserOrigin;
    setUserEdited(false);
    setBaseUrlInput(target);
  };

  const handleCopy = async (kind: 'fan' | 'staff', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTarget(kind);
      window.setTimeout(() => setCopiedTarget(null), 1800);
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
  };

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink flex flex-col justify-between">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Top Stage Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-night-surface px-5 py-4 shadow-md">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-night-ink">
                SetRoute · NIBIRU Live Activity Pass
              </h1>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold',
                  connected
                    ? 'border-night-emerald/40 bg-night-emerald/14 text-emerald-200'
                    : 'border-night-amber/40 bg-night-amber/14 text-amber-200',
                )}
              >
                <Radio className="h-3 w-3" />
                {connected ? 'SSE LIVE' : 'SYNC...'}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-night-secondary">
              Scanează cu camera telefonului pe aceeași rețea Wi-Fi / LAN sau prin tunel HTTPS · Filming Your Own Music Video
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold',
                stillLocalhost
                  ? 'border-night-amber/45 bg-night-amber/15 text-amber-200'
                  : 'border-night-emerald/40 bg-night-emerald/14 text-emerald-200',
              )}
            >
              <Wifi className="h-3.5 w-3.5" />
              {stillLocalhost ? 'Localhost (setați IP LAN / Tunel)' : 'LAN / Tunel Scannable'}
            </span>

            {snapshot ? (
              <span className="rounded-lg border border-white/15 bg-night-elevated px-3 py-1.5 font-mono text-sm font-bold text-night-ink tabular-nums">
                {minutesToHHMM(snapshot.festivalClock)}
              </span>
            ) : null}
          </div>
        </header>

        {/* Editable Base URL Bar */}
        <section className="rounded-2xl border border-white/10 bg-night-surface px-4 py-3.5 sm:px-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label
              htmlFor="qr-base-url-input"
              className="inline-flex items-center gap-2 text-xs font-semibold text-night-secondary whitespace-nowrap"
            >
              <Globe className="h-4 w-4 text-night-cobalt" />
              <span>Base URL (LAN / ngrok / cloudflared):</span>
            </label>

            <div className="flex flex-1 flex-wrap items-center gap-2">
              <input
                id="qr-base-url-input"
                type="url"
                value={baseUrlInput}
                onChange={(e) => {
                  setUserEdited(true);
                  setBaseUrlInput(e.target.value);
                }}
                placeholder="http://192.168.1.x:3000 sau https://demo.trycloudflare.com"
                className="min-h-[42px] flex-1 min-w-[240px] rounded-xl border border-white/15 bg-night-bg px-3.5 font-mono text-sm text-night-ink placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
              />

              <button
                type="button"
                id="qr-reset-lan-btn"
                onClick={handleResetToLan}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-night-elevated px-3.5 text-xs font-semibold text-night-ink transition hover:border-night-cobalt/50 hover:bg-night-cobalt/15 active:scale-[0.97] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset la LAN</span>
              </button>
            </div>
          </div>

          {ipv4List.length > 1 ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5 text-xs">
              <span className="text-night-muted">Interfețe IPv4 detectate:</span>
              {ipv4List.map((ip) => {
                const candidate = `http://${ip}:${networkPort}`;
                const active = effectiveBaseUrl === candidate;
                return (
                  <button
                    key={ip}
                    type="button"
                    onClick={() => {
                      setUserEdited(true);
                      setBaseUrlInput(candidate);
                    }}
                    className={cn(
                      'rounded-md border px-2 py-0.5 font-mono text-[11px] transition cursor-pointer',
                      active
                        ? 'border-night-cobalt bg-night-cobalt/20 text-blue-200'
                        : 'border-white/12 bg-night-bg text-night-secondary hover:border-white/25 hover:text-night-ink',
                    )}
                  >
                    {candidate}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* Dual Side-by-Side Scannable QR Cards */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* 1. Left: Fan QR — SetRoute Client (/app) */}
          <div
            data-testid="qr-card-fan"
            className="flex flex-col items-center rounded-2xl border border-night-cobalt/35 bg-night-surface p-6 sm:p-8 text-center shadow-xl"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-night-cobalt/40 bg-night-cobalt/15 px-3.5 py-1 text-xs font-semibold text-blue-200">
              <Smartphone className="h-3.5 w-3.5 text-night-cobalt" />
              <span>Telefon Participant</span>
            </div>

            <h2 className="mt-3 text-xl sm:text-2xl font-bold tracking-[-0.02em] text-night-ink">
              Fan QR — SetRoute Client
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-night-secondary">
              Planificare în limba română, Standby FIFO &amp; Pass Digital Live
            </p>

            {/* Pure White Quiet-Zone QR Block */}
            <div className="mt-6 rounded-2xl bg-white p-6 shadow-lg ring-4 ring-white/10">
              <QRCodeSVG
                value={fanUrl}
                size={256}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#080A10"
                marginSize={2}
              />
            </div>

            {/* Printed URL & Quick Actions */}
            <div className="mt-6 w-full space-y-2.5">
              <div
                data-testid="qr-fan-url"
                className="rounded-xl border border-white/12 bg-night-bg px-3.5 py-2.5 font-mono text-xs sm:text-sm font-semibold text-blue-200 break-all"
              >
                {fanUrl}
              </div>

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('fan', fanUrl)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-night-elevated px-3 text-xs font-semibold text-night-ink transition hover:border-white/30 active:scale-[0.97] cursor-pointer"
                >
                  {copiedTarget === 'fan' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-night-emerald" />
                      <span>Copiat</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiază link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('/app')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-night-cobalt px-3.5 text-xs font-semibold text-white transition hover:bg-blue-500 active:scale-[0.97] cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Deschide /app</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. Right: Staff QR — Booth Console (/staff) */}
          <div
            data-testid="qr-card-staff"
            className="flex flex-col items-center rounded-2xl border border-night-emerald/35 bg-night-surface p-6 sm:p-8 text-center shadow-xl"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-night-emerald/40 bg-night-emerald/15 px-3.5 py-1 text-xs font-semibold text-emerald-200">
              <Tablet className="h-3.5 w-3.5 text-night-emerald" />
              <span>Tabletă / Telefon Operator Stand</span>
            </div>

            <h2 className="mt-3 text-xl sm:text-2xl font-bold tracking-[-0.02em] text-night-ink">
              Staff QR — Booth Console
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-night-secondary">
              KPI-uri Sponsor, Sesiuni West/East, Check-in Verificat &amp; Audit Swap
            </p>

            {/* Pure White Quiet-Zone QR Block */}
            <div className="mt-6 rounded-2xl bg-white p-6 shadow-lg ring-4 ring-white/10">
              <QRCodeSVG
                value={staffUrl}
                size={256}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#080A10"
                marginSize={2}
              />
            </div>

            {/* Printed URL & Quick Actions */}
            <div className="mt-6 w-full space-y-2.5">
              <div
                data-testid="qr-staff-url"
                className="rounded-xl border border-white/12 bg-night-bg px-3.5 py-2.5 font-mono text-xs sm:text-sm font-semibold text-emerald-200 break-all"
              >
                {staffUrl}
              </div>

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('staff', staffUrl)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-night-elevated px-3 text-xs font-semibold text-night-ink transition hover:border-white/30 active:scale-[0.97] cursor-pointer"
                >
                  {copiedTarget === 'staff' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-night-emerald" />
                      <span>Copiat</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiază link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('/staff')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-night-emerald px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-500 active:scale-[0.97] cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Deschide /staff</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
