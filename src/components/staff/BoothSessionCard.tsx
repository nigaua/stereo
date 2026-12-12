import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  RefreshCw,
  Sparkles,
  UserPlus,
  UserX,
  Video,
} from 'lucide-react';
import {
  getWalkMinutes,
  minutesToHHMM,
  type ActivitySession,
  type BookingRecord,
  type BookingSource,
} from '@/shared/types';
import { apiCancelBooking, apiRecordWalkIn } from '@/api/client';
import { cn } from '@/lib/cn';

export interface BoothSessionCardProps {
  session: ActivitySession;
  bookings: BookingRecord[];
  festivalClock: number;
  onOpenCheckIn: (passCode: string, autoRescan?: boolean) => void;
}

function sourceBadgeStyle(source: BookingSource): string {
  switch (source) {
    case 'STANDBY_SWAP':
    case 'STANDBY_DIRECT':
      return 'border-night-emerald/40 bg-night-emerald/15 text-emerald-200';
    case 'WALK_IN':
      return 'border-night-cobalt/40 bg-night-cobalt/15 text-blue-200';
    case 'DIRECT':
      return 'border-white/20 bg-white/10 text-night-ink';
    case 'INITIAL':
    default:
      return 'border-white/12 bg-night-bg/80 text-night-secondary';
  }
}

export function BoothSessionCard({
  session,
  bookings,
  festivalClock,
  onOpenCheckIn,
}: BoothSessionCardProps) {
  const activeOrCheckedBookings = bookings.filter(
    (b) => b.status === 'ACTIVE' || b.status === 'CHECKED_IN',
  );
  const historicalBookings = bookings.filter(
    (b) => b.status === 'CANCELLED' || b.status === 'SWAPPED_OUT',
  );

  const occupiedPlaces = activeOrCheckedBookings.reduce((sum, b) => sum + b.groupSize, 0);
  const remainingPlaces = Math.max(0, session.capacity - occupiedPlaces);
  const isBeforeCutoff = festivalClock <= session.cutoffTime;
  const canRecordWalkIn = remainingPlaces > 0 && isBeforeCutoff;

  const [walkInSize, setWalkInSize] = useState<number>(() =>
    Math.max(1, Math.min(4, remainingPlaces || 4)),
  );
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [walkInBusy, setWalkInBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (remainingPlaces > 0) {
      setWalkInSize(Math.min(4, remainingPlaces));
    }
  }, [remainingPlaces]);

  const handleCancelNoShow = async (booking: BookingRecord) => {
    setBusyBookingId(booking.id);
    setActionError(null);
    try {
      await apiCancelBooking(booking.id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Eroare la anularea rezervării.',
      );
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleWalkIn = async () => {
    if (!canRecordWalkIn) return;
    const clampedCount = Math.max(1, Math.min(walkInSize, remainingPlaces));
    setWalkInBusy(true);
    setActionError(null);
    try {
      await apiRecordWalkIn(session.id, clampedCount);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Eroare la înregistrarea walk-in.',
      );
    } finally {
      setWalkInBusy(false);
    }
  };

  const walkInChoices = Array.from({ length: remainingPlaces }, (_, idx) => idx + 1);

  return (
    <section
      data-testid={`booth-session-${session.id}`}
      className="flex flex-col rounded-2xl border border-white/10 bg-night-surface p-4 sm:p-5 shadow-md"
    >
      {/* Session Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-night-cobalt/35 bg-night-cobalt/15 px-2.5 py-0.5 text-xs font-semibold text-blue-200">
              <Video className="h-3.5 w-3.5 text-night-cobalt" />
              {session.boothZone}
            </span>
            <span className="font-mono text-base font-semibold text-night-ink tabular-nums">
              {minutesToHHMM(session.startTime)} – {minutesToHHMM(session.endTime)}
            </span>
          </div>
          <h3 className="mt-1.5 text-sm font-semibold text-night-ink">{session.title}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums',
              isBeforeCutoff
                ? 'border-white/12 bg-night-elevated text-night-secondary'
                : 'border-night-coral/40 bg-night-coral/15 text-red-200',
            )}
          >
            <Clock className="h-3.5 w-3.5" />
            Cutoff {minutesToHHMM(session.cutoffTime)}
          </span>

          <span
            data-testid={`capacity-badge-${session.id}`}
            className={cn(
              'rounded-lg border px-3 py-1 font-mono text-sm font-bold tabular-nums',
              occupiedPlaces >= session.capacity
                ? 'border-night-emerald/40 bg-night-emerald/15 text-emerald-200'
                : occupiedPlaces > 0
                  ? 'border-night-amber/40 bg-night-amber/15 text-amber-200'
                  : 'border-white/15 bg-night-elevated text-night-secondary',
            )}
          >
            {occupiedPlaces}/{session.capacity}
          </span>
        </div>
      </div>

      {/* Inline Action Error */}
      {actionError ? (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-night-coral/40 bg-night-coral/12 px-3 py-2 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-night-coral" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {/* Active / Checked-in Bookings */}
      <div className="mt-3.5 flex-1 space-y-3">
        {activeOrCheckedBookings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-night-bg/60 p-4 text-center">
            <p className="text-xs font-medium text-night-secondary">
              0/{session.capacity} locuri ocupate · Sesiune deschisă ({remainingPlaces} locuri libere)
            </p>
          </div>
        ) : (
          activeOrCheckedBookings.map((booking) => {
            const isLocked = Boolean(booking.lockedByOfferId);
            const isCheckedIn = booking.status === 'CHECKED_IN';
            const walkMins = getWalkMinutes(booking.currentZone, session.boothZone);

            return (
              <div
                key={booking.id}
                data-testid={`booking-card-${booking.passCode}`}
                className={cn(
                  'rounded-xl border p-3.5 transition',
                  isLocked
                    ? 'border-night-amber/55 bg-night-amber/[0.08]'
                    : isCheckedIn
                      ? 'border-night-emerald/40 bg-night-emerald/[0.07]'
                      : 'border-white/12 bg-night-elevated/80',
                )}
              >
                {/* CRITICAL PROTECTED-BOOKING LOCK BADGE */}
                {isLocked ? (
                  <div
                    data-testid={`lock-badge-${booking.passCode}`}
                    className="mb-2.5 flex items-center gap-2 rounded-lg border border-night-amber/60 bg-night-amber/20 px-3 py-2 text-xs font-semibold text-amber-100"
                  >
                    <Lock className="h-4 w-4 shrink-0 text-night-amber" />
                    <span>
                      BLOCAT &amp; PROTEJAT — Swap în așteptare (activ până la dublă confirmare)
                    </span>
                  </div>
                ) : null}

                {/* Group Name + Code + Size */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-night-ink">
                        {booking.groupName} ·{' '}
                        <span className="font-mono text-night-cobalt">
                          {booking.passCode}
                        </span>
                      </span>
                      <span className="rounded-md border border-white/12 bg-night-bg/80 px-2 py-0.5 font-mono text-xs font-semibold text-night-ink tabular-nums">
                        {booking.groupSize} pers.
                      </span>
                    </div>

                    {/* Zone + Flexible + Source Badges */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-night-surface px-2 py-0.5 text-[11px] font-medium text-night-secondary">
                        <MapPin className="h-3 w-3 text-night-cobalt" />
                        {booking.currentZone}{' '}
                        <span className="font-mono text-night-muted tabular-nums">
                          ({walkMins}m)
                        </span>
                      </span>

                      {booking.flexible ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-night-emerald/35 bg-night-emerald/12 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                          <Sparkles className="h-3 w-3 text-night-emerald" />
                          Flexibil pt. mai devreme
                        </span>
                      ) : null}

                      <span
                        className={cn(
                          'rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold',
                          sourceBadgeStyle(booking.source),
                        )}
                      >
                        {booking.source}
                      </span>
                    </div>
                  </div>

                  {/* Verified Badge if Checked In */}
                  {isCheckedIn ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-night-emerald/45 bg-night-emerald/18 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-100 tabular-nums">
                      <CheckCircle2 className="h-3.5 w-3.5 text-night-emerald" />
                      Verificat {booking.verifiedCount ?? booking.groupSize}/
                      {booking.groupSize}
                      {booking.checkedInAt !== null
                        ? ` · ${minutesToHHMM(booking.checkedInAt)}`
                        : ''}
                    </span>
                  ) : null}
                </div>

                {/* Action Controls */}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5">
                  {booking.status === 'ACTIVE' ? (
                    <>
                      <button
                        type="button"
                        id={`checkin-btn-${booking.passCode}`}
                        disabled={busyBookingId === booking.id}
                        onClick={() => onOpenCheckIn(booking.passCode, false)}
                        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-night-cobalt px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 active:scale-[0.98] cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Check-in</span>
                      </button>

                      <button
                        type="button"
                        id={`cancel-btn-${booking.passCode}`}
                        disabled={busyBookingId === booking.id}
                        onClick={() => void handleCancelNoShow(booking)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-night-coral/40 bg-night-coral/12 px-3 text-xs font-semibold text-red-200 transition hover:bg-night-coral/22 active:scale-[0.98] cursor-pointer disabled:opacity-50"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        <span>Anulează (No-Show)</span>
                      </button>
                    </>
                  ) : isCheckedIn ? (
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-emerald-200/85 tabular-nums">
                        Rezervat: {booking.groupSize} · Prezenți verificați:{' '}
                        {booking.verifiedCount ?? booking.groupSize}
                      </span>
                      <button
                        type="button"
                        id={`rescan-btn-${booking.passCode}`}
                        onClick={() => onOpenCheckIn(booking.passCode, true)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-night-surface px-3 text-xs font-semibold text-night-ink transition hover:border-night-amber/50 hover:text-amber-200 active:scale-[0.97] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Testează rescanare cod</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* + Walk-in (1-4 pers) Control when capacity remains before cutoff */}
      {canRecordWalkIn ? (
        <div
          data-testid={`walkin-panel-${session.id}`}
          className="mt-3.5 rounded-xl border border-night-cobalt/30 bg-night-cobalt/[0.07] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-blue-100">
              + Walk-in direct ({remainingPlaces}{' '}
              {remainingPlaces === 1 ? 'loc disponibil' : 'locuri disponibile'})
            </span>
            <span className="text-[11px] text-night-secondary">
              0 vizitatori din standby revendicați
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              {walkInChoices.map((count) => {
                const selected = Math.min(walkInSize, remainingPlaces) === count;
                return (
                  <button
                    key={count}
                    type="button"
                    id={`walkin-size-${session.id}-${count}`}
                    onClick={() => setWalkInSize(count)}
                    className={cn(
                      'min-h-[40px] min-w-[40px] rounded-lg border px-2.5 font-mono text-xs font-semibold tabular-nums transition active:scale-[0.97] cursor-pointer',
                      selected
                        ? 'border-night-cobalt bg-night-cobalt text-white'
                        : 'border-white/15 bg-night-surface text-night-ink hover:border-white/25',
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              id={`walkin-submit-${session.id}`}
              disabled={walkInBusy}
              onClick={() => void handleWalkIn()}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-night-cobalt/50 bg-night-cobalt/20 px-3 text-xs font-semibold text-blue-100 transition hover:bg-night-cobalt/30 active:scale-[0.98] cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>
                + Walk-in ({Math.min(walkInSize, remainingPlaces)} pers)
              </span>
            </button>
          </div>
        </div>
      ) : remainingPlaces > 0 && !isBeforeCutoff ? (
        <div className="mt-3.5 rounded-xl border border-white/10 bg-night-bg/60 px-3 py-2 text-xs text-night-muted">
          Cutoff depășit ({minutesToHHMM(session.cutoffTime)}) — înregistrarea walk-in este închisă.
        </div>
      ) : null}

      {/* Compact Audit History for Swapped-Out / Cancelled Bookings */}
      {historicalBookings.length > 0 ? (
        <div className="mt-3 border-t border-white/10 pt-2.5 space-y-1">
          <div className="text-[11px] font-medium text-night-muted">
            Istoric sesiune:
          </div>
          {historicalBookings.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-night-bg/50 px-2.5 py-1.5 text-[11px] text-night-secondary"
            >
              <span>
                {b.groupName} · <span className="font-mono">#{b.passCode}</span> ({b.groupSize}{' '}
                pers.)
              </span>
              <span className="font-mono">
                {b.status === 'SWAPPED_OUT'
                  ? `Mutat prin swap → #${b.replacedByPassCode ?? '—'}`
                  : 'Anulat (No-Show)'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
