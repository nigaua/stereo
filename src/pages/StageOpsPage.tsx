import { Radio, Sliders } from 'lucide-react';
import { minutesToHHMM } from '@/shared/types';
import { useFestivalSnapshot } from '@/api/client';
import { StageOpsDrawer } from '@/components/staff/StageOpsDrawer';
import { cn } from '@/lib/cn';

export function StageOpsPage() {
  const { snapshot, connected, error } = useFestivalSnapshot();

  const pendingOffers =
    snapshot?.swapOffers.filter((o) => o.status === 'PENDING').length ?? 0;

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink">
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6 sm:py-8 space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-night-surface px-5 py-4 shadow-md">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-night-cobalt/35 bg-night-cobalt/15 text-night-cobalt">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-[-0.02em] text-night-ink">
                NIBIRU · Stage Ops Control
              </h1>
              <p className="text-xs text-night-secondary">
                Regie tehnică live · Ceas, orar scene, expirare 120s și resetare globală
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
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
            <span className="rounded-lg border border-white/15 bg-night-elevated px-3 py-1 font-mono text-sm font-bold text-night-ink tabular-nums">
              {snapshot ? minutesToHHMM(snapshot.festivalClock) : '19:05'}
            </span>
          </div>
        </header>

        {error ? (
          <div className="rounded-xl border border-night-coral/40 bg-night-coral/12 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        ) : null}

        {/* Quick Live Telemetry Summary */}
        {snapshot ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-night-surface p-3">
              <div className="text-[11px] text-night-secondary">Rezervat</div>
              <div className="mt-1 font-mono text-lg font-bold text-night-ink tabular-nums">
                {snapshot.kpis.bookedPlaces}/{snapshot.kpis.totalCapacity}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-night-surface p-3">
              <div className="text-[11px] text-night-secondary">Verificat</div>
              <div className="mt-1 font-mono text-lg font-bold text-night-emerald tabular-nums">
                {snapshot.kpis.verifiedAttendance}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-night-surface p-3">
              <div className="text-[11px] text-night-secondary">Standby Salvat</div>
              <div className="mt-1 font-mono text-lg font-bold text-night-ink tabular-nums">
                {snapshot.kpis.standbyRecoveredPlaces}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-night-surface p-3">
              <div className="text-[11px] text-night-secondary">Oferte Active</div>
              <div className="mt-1 font-mono text-lg font-bold text-night-amber tabular-nums">
                {pendingOffers}
              </div>
            </div>
          </div>
        ) : null}

        {/* Shared Stage Ops Controls */}
        <StageOpsDrawer snapshot={snapshot} mode="standalone" />
      </div>
    </div>
  );
}
