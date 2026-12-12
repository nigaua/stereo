import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import {
  minutesToHHMM,
  type ActivitySession,
  type BookingRecord,
  type CheckInResponse,
  type FestivalSnapshot,
} from '@/shared/types';
import { apiCheckIn } from '@/api/client';
import { cn } from '@/lib/cn';

export interface CheckInModalProps {
  open: boolean;
  initialPassCode: string;
  autoRescanOnOpen?: boolean;
  snapshot: FestivalSnapshot | null;
  onClose: () => void;
}

export function CheckInModal({
  open,
  initialPassCode,
  autoRescanOnOpen = false,
  snapshot,
  onClose,
}: CheckInModalProps) {
  const [passCodeInput, setPassCodeInput] = useState(initialPassCode.toUpperCase());
  const [presentCount, setPresentCount] = useState<number>(4);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<CheckInResponse | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const normalizedCode = passCodeInput.trim().toUpperCase();

  const matchedBooking: BookingRecord | null =
    snapshot?.bookings.find((b) => b.passCode.toUpperCase() === normalizedCode) ?? null;

  const matchedSession: ActivitySession | null =
    matchedBooking && snapshot
      ? snapshot.sessions.find((s) => s.id === matchedBooking.sessionId) ?? null
      : null;

  const maxHeadcount = matchedBooking ? matchedBooking.groupSize : 4;

  useEffect(() => {
    if (!open) {
      autoTriggeredRef.current = false;
      return;
    }
    const clean = initialPassCode.trim().toUpperCase();
    setPassCodeInput(clean);
    setLastResult(null);
    setNetworkError(null);
    const found =
      snapshot?.bookings.find((b) => b.passCode.toUpperCase() === clean) ?? null;
    setPresentCount(found ? found.groupSize : 4);
  }, [open, initialPassCode]);

  useEffect(() => {
    if (!open) return;
    if (matchedBooking) {
      setPresentCount((prev) =>
        prev >= 1 && prev <= matchedBooking.groupSize ? prev : matchedBooking.groupSize,
      );
    }
  }, [open, matchedBooking?.id, matchedBooking?.groupSize]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const executeCheckIn = useCallback(
    async (codeToSubmit: string, countToSubmit: number) => {
      const cleanCode = codeToSubmit.trim().toUpperCase();
      if (!cleanCode) return;
      setSubmitting(true);
      setNetworkError(null);
      try {
        const response = await apiCheckIn(cleanCode, countToSubmit);
        setLastResult(response);
      } catch (err) {
        setNetworkError(
          err instanceof Error ? err.message : 'Eroare de rețea la verificarea pass-ului.',
        );
      } finally {
        setSubmitting(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (open && autoRescanOnOpen && initialPassCode && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      const clean = initialPassCode.trim().toUpperCase();
      const found =
        snapshot?.bookings.find((b) => b.passCode.toUpperCase() === clean) ?? null;
      const count = found?.verifiedCount ?? found?.groupSize ?? 1;
      void executeCheckIn(clean, count);
    }
  }, [open, autoRescanOnOpen, initialPassCode, snapshot, executeCheckIn]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeCheckIn(normalizedCode, presentCount);
  };

  const headcountOptions = Array.from({ length: maxHeadcount }, (_, idx) => idx + 1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
      data-testid="checkin-modal-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkin-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-white/15 bg-night-surface p-5 sm:p-6 text-night-ink shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-night-cobalt/35 bg-night-cobalt/15 text-night-cobalt">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="checkin-modal-title"
                className="text-lg font-semibold tracking-[-0.02em] text-night-ink"
              >
                Verificare Pass &amp; Check-in Stand
              </h2>
              <p className="text-xs text-night-secondary">
                Ceas festival:{' '}
                <span className="font-mono font-semibold text-night-ink tabular-nums">
                  {snapshot ? minutesToHHMM(snapshot.festivalClock) : '--:--'}
                </span>{' '}
                · Confirmare prezență reală &amp; protecție anti-duplicat
              </p>
            </div>
          </div>

          <button
            type="button"
            id="checkin-modal-close-btn"
            onClick={onClose}
            aria-label="Închide fereastra check-in"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-night-elevated text-night-secondary transition hover:border-white/25 hover:text-night-ink active:scale-[0.97] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Pass Code Input */}
          <div>
            <label
              htmlFor="modal-pass-code-input"
              className="block text-xs font-medium text-night-secondary"
            >
              Cod Pass (4 caractere)
            </label>
            <div className="mt-1.5 flex items-center gap-2.5">
              <input
                id="modal-pass-code-input"
                type="text"
                maxLength={10}
                value={passCodeInput}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setPassCodeInput(next);
                  setLastResult(null);
                  setNetworkError(null);
                  const found =
                    snapshot?.bookings.find(
                      (b) => b.passCode.toUpperCase() === next.trim(),
                    ) ?? null;
                  if (found) {
                    setPresentCount(found.groupSize);
                  }
                }}
                placeholder="Ex: W401, E892"
                className="min-h-[46px] flex-1 rounded-xl border border-white/15 bg-night-bg px-4 font-mono text-lg font-semibold tracking-wider text-night-ink uppercase tabular-nums placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
              />
            </div>
          </div>

          {/* Matched Booking Summary */}
          {matchedBooking ? (
            <div className="rounded-xl border border-white/10 bg-night-elevated/80 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-night-ink">
                    {matchedBooking.groupName}{' '}
                    <span className="font-mono text-night-cobalt">
                      #{matchedBooking.passCode}
                    </span>
                  </div>
                  {matchedSession ? (
                    <div className="text-xs text-night-secondary font-mono tabular-nums">
                      {matchedSession.boothZone} · {minutesToHHMM(matchedSession.startTime)} –{' '}
                      {minutesToHHMM(matchedSession.endTime)} · Cutoff{' '}
                      {minutesToHHMM(matchedSession.cutoffTime)}
                    </div>
                  ) : null}
                </div>

                <span
                  className={cn(
                    'rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums',
                    matchedBooking.status === 'CHECKED_IN'
                      ? 'border-night-emerald/40 bg-night-emerald/15 text-emerald-200'
                      : matchedBooking.status === 'ACTIVE'
                        ? 'border-night-cobalt/40 bg-night-cobalt/15 text-blue-200'
                        : 'border-night-coral/40 bg-night-coral/15 text-red-200',
                  )}
                >
                  {matchedBooking.status === 'CHECKED_IN'
                    ? `DEJA VERIFICAT (${matchedBooking.verifiedCount ?? matchedBooking.groupSize}/${matchedBooking.groupSize} la ${
                        matchedBooking.checkedInAt !== null
                          ? minutesToHHMM(matchedBooking.checkedInAt)
                          : '--:--'
                      })`
                    : matchedBooking.status === 'ACTIVE'
                      ? `ACTIV · ${matchedBooking.groupSize} locuri`
                      : matchedBooking.status}
                </span>
              </div>

              {matchedBooking.replacedByPassCode ? (
                <p className="text-xs text-amber-200">
                  Acest pass a fost înlocuit prin swap atomic cu{' '}
                  <span className="font-mono font-semibold">
                    #{matchedBooking.replacedByPassCode}
                  </span>
                  .
                </p>
              ) : null}
            </div>
          ) : normalizedCode.length > 0 ? (
            <div className="rounded-xl border border-white/10 bg-night-elevated/50 px-3.5 py-2.5 text-xs text-night-secondary">
              Codul <span className="font-mono font-semibold text-night-ink">{normalizedCode}</span>{' '}
              nu apare în rezervările curente — puteți trimite verificarea către backend.
            </div>
          ) : null}

          {/* Headcount Selector (1 .. booking.groupSize) */}
          <div className="rounded-xl border border-white/10 bg-night-elevated/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-night-ink">
                <Users className="h-4 w-4 text-night-cobalt" />
                <span>Persoane prezente efectiv la stand</span>
              </div>
              <span className="font-mono text-xs text-night-secondary tabular-nums">
                Rezervat: <strong className="text-night-ink">{maxHeadcount}</strong> · Prezenți:{' '}
                <strong className="text-night-emerald">{presentCount}</strong>
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-4 gap-2">
              {headcountOptions.map((num) => {
                const selected = presentCount === num;
                return (
                  <button
                    key={num}
                    type="button"
                    id={`checkin-headcount-${num}`}
                    onClick={() => setPresentCount(num)}
                    className={cn(
                      'min-h-[44px] rounded-lg border font-mono text-sm font-semibold tabular-nums transition active:scale-[0.97] cursor-pointer',
                      selected
                        ? 'border-night-cobalt bg-night-cobalt text-white shadow-sm'
                        : 'border-white/12 bg-night-surface text-night-ink hover:border-white/25',
                    )}
                  >
                    {num} {num === 1 ? 'pers' : 'pers'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Submit / Rescan Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              id="modal-confirm-checkin-btn"
              disabled={submitting || !normalizedCode}
              className={cn(
                'inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-md transition active:scale-[0.98] cursor-pointer disabled:opacity-50',
                matchedBooking?.status === 'CHECKED_IN'
                  ? 'border border-night-amber/50 bg-night-amber/25 text-amber-100 hover:bg-night-amber/35'
                  : 'bg-night-emerald hover:bg-emerald-500',
              )}
            >
              {matchedBooking?.status === 'CHECKED_IN' ? (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Testează rescanare cod ({normalizedCode})</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    Confirmă Check-in ({presentCount}/{maxHeadcount} pers.)
                  </span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Network Error */}
        {networkError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-night-coral/40 bg-night-coral/12 p-3.5 text-xs text-red-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-night-coral" />
            <span>{networkError}</span>
          </div>
        ) : null}

        {/* CheckInResponse Feedback */}
        {lastResult ? (
          <div className="mt-4">
            {lastResult.ok ? (
              <div
                role="status"
                id="checkin-verified-alert"
                className="rounded-xl border border-night-emerald/45 bg-night-emerald/14 p-4 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-night-emerald" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-emerald-100">
                      {lastResult.messageRo}
                    </div>
                    {lastResult.booking ? (
                      <div className="font-mono text-xs text-emerald-200/90 tabular-nums">
                        Cod #{lastResult.booking.passCode} · Rezervat:{' '}
                        {lastResult.booking.groupSize}, Prezenți verificați:{' '}
                        {lastResult.booking.verifiedCount ?? presentCount} · Ora{' '}
                        {lastResult.booking.checkedInAt !== null
                          ? minutesToHHMM(lastResult.booking.checkedInAt)
                          : snapshot
                            ? minutesToHHMM(snapshot.festivalClock)
                            : '--:--'}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-night-emerald/25 pt-2.5">
                  <span className="text-[11px] text-emerald-200/80">
                    Demonstrează idempotența anti-duplicat:
                  </span>
                  <button
                    type="button"
                    id="modal-test-rescan-btn"
                    disabled={submitting}
                    onClick={() => void executeCheckIn(normalizedCode, presentCount)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-night-bg/80 px-3 text-xs font-semibold text-night-ink transition hover:border-night-amber/50 hover:text-amber-200 active:scale-[0.97] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Testează rescanare cod</span>
                  </button>
                </div>
              </div>
            ) : lastResult.duplicate ? (
              <div
                role="alert"
                id="checkin-duplicate-alert"
                className="rounded-xl border-2 border-night-coral/60 bg-night-coral/15 p-4"
              >
                <div className="flex items-start gap-3">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-night-coral" />
                  <div className="space-y-1">
                    <div className="text-xs font-semibold tracking-wide text-red-300 uppercase">
                      Scanare Dublă Blocată (Idempotență Activă)
                    </div>
                    <div className="text-sm font-semibold text-white">
                      {lastResult.messageRo}
                    </div>
                    <div className="text-xs text-red-200/85">
                      Prezența verificată totală a rămas la{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {lastResult.snapshot.kpis.verifiedAttendance}
                      </span>{' '}
                      · Scanări duble blocate:{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {lastResult.snapshot.kpis.duplicateScansBlocked}
                      </span>
                      .
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="alert"
                id="checkin-rejected-alert"
                className="rounded-xl border border-night-coral/50 bg-night-coral/14 p-4"
              >
                <div className="flex items-start gap-3">
                  <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-night-coral" />
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-red-300 uppercase">
                      Check-in Respins
                    </div>
                    <div className="text-sm font-semibold text-red-100">
                      {lastResult.messageRo}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
