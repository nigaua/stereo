import { useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  QrCode,
  Radio,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { minutesToHHMM } from '@/shared/types';
import { useFestivalSnapshot } from '@/api/client';
import { BoothSessionCard } from '@/components/staff/BoothSessionCard';
import { CheckInModal } from '@/components/staff/CheckInModal';
import { StageOpsDrawer } from '@/components/staff/StageOpsDrawer';
import { StandbyReasoningPanel } from '@/components/staff/StandbyReasoningPanel';
import { cn } from '@/lib/cn';

export function StaffConsolePage() {
  const [opsOpen, setOpsOpen] = useState(false);
  const [quickCode, setQuickCode] = useState('');
  const [checkInModalState, setCheckInModalState] = useState<{
    open: boolean;
    passCode: string;
    autoRescan: boolean;
  }>({
    open: false,
    passCode: '',
    autoRescan: false,
  });

  const { snapshot, connected, error } = useFestivalSnapshot({
    onResetEpochChange: () => {
      setQuickCode('');
      setCheckInModalState({ open: false, passCode: '', autoRescan: false });
    },
  });

  const openCheckInForCode = (code: string, autoRescan = false) => {
    setCheckInModalState({
      open: true,
      passCode: code.trim().toUpperCase(),
      autoRescan,
    });
  };

  const handleQuickLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase();
    if (!cleaned) return;
    openCheckInForCode(cleaned, false);
  };

  const kpis = snapshot?.kpis ?? {
    totalCapacity: 8,
    bookedPlaces: 0,
    verifiedAttendance: 0,
    walkInAttendance: 0,
    standbyRecoveredPlaces: 0,
    duplicateScansBlocked: 0,
  };

  const sessions = [...(snapshot?.sessions ?? [])].sort(
    (a, b) => a.startTime - b.startTime,
  );

  const sideShow = snapshot?.shows.find((s) => s.id === 'show_side');
  const mainShow = snapshot?.shows.find((s) => s.id === 'show_main');

  const verifiedSubparts: string[] = [];
  if (kpis.walkInAttendance > 0) {
    verifiedSubparts.push(`${kpis.walkInAttendance} walk-in`);
  }
  if (kpis.duplicateScansBlocked > 0) {
    verifiedSubparts.push(`${kpis.duplicateScansBlocked} scanări duble blocate`);
  }

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink">
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-5 space-y-5">
        {/* 1. Top Operator Header */}
        <header className="rounded-2xl border border-white/10 bg-night-surface px-4 py-3.5 sm:px-5 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Brand & Live SSE Indicator */}
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.025em] text-night-ink">
                    NIBIRU · Sponsor Video Booth Console
                  </h1>
                  <span
                    data-testid="staff-sse-indicator"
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

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-night-secondary">
                  <span>Filming Your Own Music Video · Gate &amp; Redistribuire</span>
                  {sideShow ? (
                    <span className="font-mono tabular-nums">
                      Side Stage End:{' '}
                      <strong className="text-night-ink">
                        {minutesToHHMM(sideShow.timeMinutes)}
                      </strong>
                    </span>
                  ) : null}
                  {mainShow ? (
                    <span className="font-mono tabular-nums">
                      Main Stage Start:{' '}
                      <strong className="text-night-ink">
                        {minutesToHHMM(mainShow.timeMinutes)}
                      </strong>
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Quick 4-char Pass Code Check-in Trigger + Clickable Live Festival Clock */}
            <div className="flex flex-wrap items-center gap-2.5">
              <form
                onSubmit={handleQuickLookupSubmit}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <QrCode className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-night-muted" />
                  <input
                    id="staff-quick-code-input"
                    type="text"
                    maxLength={10}
                    value={quickCode}
                    onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
                    placeholder="Cod Pass (W401 / E892)"
                    aria-label="Căutare rapidă cod pass check-in"
                    className="min-h-[44px] w-44 sm:w-48 rounded-xl border border-white/15 bg-night-bg pr-3 pl-9 font-mono text-xs font-semibold tracking-wider text-night-ink uppercase tabular-nums placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  id="staff-quick-checkin-btn"
                  disabled={!quickCode.trim()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-night-cobalt px-3.5 text-xs font-semibold text-white transition hover:bg-blue-500 active:scale-[0.97] cursor-pointer disabled:opacity-45"
                >
                  Check-in
                </button>
              </form>

              {/* Discreet Clickable Live Festival Clock -> Toggles StageOpsDrawer */}
              <button
                type="button"
                id="staff-clock-ops-trigger"
                onClick={() => setOpsOpen((prev) => !prev)}
                title="Ceasul Festivalului (Festival Stage Ops)"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-night-elevated px-3.5 py-2 font-mono text-base font-bold text-night-ink tabular-nums transition hover:border-night-cobalt/50 hover:bg-night-elevated/90 active:scale-[0.97] cursor-pointer"
              >
                <Clock className="h-4 w-4 text-night-cobalt" />
                <span>
                  {snapshot ? minutesToHHMM(snapshot.festivalClock) : '19:05'}
                </span>
              </button>
            </div>
          </div>

          {error ? (
            <div className="mt-3 rounded-lg border border-night-coral/40 bg-night-coral/12 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          ) : null}
        </header>

        {/* 2. Sponsor KPI Strip */}
        <section
          aria-label="Indicatori Sponsor KPI"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-3"
        >
          {/* KPI 1: Locuri Rezervate */}
          <div
            data-testid="kpi-booked-places"
            className="rounded-2xl border border-white/10 bg-night-surface p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-night-secondary">
                Locuri Rezervate
              </span>
              <Users className="h-4 w-4 text-night-cobalt" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold tracking-tight text-night-ink tabular-nums">
              {kpis.bookedPlaces}/{kpis.totalCapacity}
            </div>
            <p className="mt-1 text-xs text-night-secondary">
              Capacitate totală alocată pe cele 2 sesiuni active
            </p>
          </div>

          {/* KPI 2: Prezență Verificată */}
          <div
            data-testid="kpi-verified-attendance"
            className="rounded-2xl border border-white/10 bg-night-surface p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-night-secondary">
                Prezență Verificată
              </span>
              <ShieldCheck className="h-4 w-4 text-night-emerald" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold tracking-tight text-night-emerald tabular-nums">
              {kpis.verifiedAttendance}
            </div>
            <p className="mt-1 text-xs text-night-secondary font-mono tabular-nums">
              {verifiedSubparts.length > 0
                ? verifiedSubparts.join(' · ')
                : 'Sosiri reale verificate la stand (idempotent)'}
            </p>
          </div>

          {/* KPI 3: Vizitatori din Standby */}
          <div
            data-testid="kpi-standby-recovered"
            className="rounded-2xl border border-white/10 bg-night-surface p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-night-secondary">
                Vizitatori din Standby
              </span>
              <Activity className="h-4 w-4 text-night-amber" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold tracking-tight text-night-ink tabular-nums">
              {kpis.standbyRecoveredPlaces}
            </div>
            <p className="mt-1 text-xs text-night-secondary">
              Recuperați prin STANDBY_DIRECT / STANDBY_SWAP (0 pt. walk-in)
            </p>
          </div>
        </section>

        {/* 3. Booth Session Cards (West Booth 19:20 - 19:30 & East Booth 19:50 - 20:00) */}
        {!snapshot ? (
          <div className="rounded-2xl border border-white/10 bg-night-surface p-8 text-center text-sm text-night-secondary">
            Se încarcă starea live a standurilor...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sessions.map((session) => {
              const sessionBookings = snapshot.bookings.filter(
                (b) => b.sessionId === session.id,
              );
              return (
                <BoothSessionCard
                  key={session.id}
                  session={session}
                  bookings={sessionBookings}
                  festivalClock={snapshot.festivalClock}
                  onOpenCheckIn={openCheckInForCode}
                />
              );
            })}
          </div>
        )}

        {/* 4. Live Standby & Redistribution Reasoning Panel */}
        {snapshot ? (
          <StandbyReasoningPanel
            standbyRequests={snapshot.standbyRequests}
            swapOffers={snapshot.swapOffers}
            sessions={snapshot.sessions}
          />
        ) : null}

        {/* Subtle Operational Status Strip */}
        <footer className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 text-[11px] text-night-muted">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-night-emerald" />
            SetRoute · Consolă Operator NIBIRU · Sincronizare SQLite + SSE în timp real
          </span>
          <span className="font-mono tabular-nums">
            Epoch #{snapshot?.resetEpoch ?? 1}
          </span>
        </footer>
      </div>

      {/* Discreet Stage Ops Drawer toggled ONLY by clicking the live clock */}
      <StageOpsDrawer
        snapshot={snapshot}
        mode="drawer"
        open={opsOpen}
        onClose={() => setOpsOpen(false)}
      />

      {/* Check-in & Anti-Duplicate Verification Modal */}
      <CheckInModal
        open={checkInModalState.open}
        initialPassCode={checkInModalState.passCode}
        autoRescanOnOpen={checkInModalState.autoRescan}
        snapshot={snapshot}
        onClose={() =>
          setCheckInModalState((prev) => ({
            ...prev,
            open: false,
            autoRescan: false,
          }))
        }
      />
    </div>
  );
}
