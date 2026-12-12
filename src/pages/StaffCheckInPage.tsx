import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ScanLine,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM } from '@/data/festivalMapGeo';
import { computeSponsorMetrics } from '@/engine/redistributionEngine';
import { useFestival, type CheckInFeedback } from '@/store/festivalStore';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.32 };

export function StaffCheckInPage() {
  const { state, checkInPass } = useFestival();
  const [codeInput, setCodeInput] = useState('');
  const [presentCount, setPresentCount] = useState<number>(4);
  const [feedback, setFeedback] = useState<CheckInFeedback | null>(null);

  const metrics = computeSponsorMetrics(state);
  const validOrCheckedPasses = state.bookings.filter((b) => b.status !== 'cancelled');

  const matchedBooking = state.bookings.find(
    (b) => b.passCode.toUpperCase() === codeInput.trim().toUpperCase(),
  );

  const handleVerify = (ev: FormEvent) => {
    ev.preventDefault();
    if (!codeInput.trim()) return;
    const res = checkInPass(codeInput, presentCount);
    setFeedback(res);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">
          Staff Gate Check-In &amp; Sponsor Verification
        </h1>
        <p className="mt-0.5 text-sm text-ink-secondary">
          Confirmă prezența efectivă la intrare cu codul pass-ului, blochează scanările repetate și
          măsoară vizitele recuperate din Standby față de walk-ins.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Check-In Terminal */}
        <div className="flex flex-col gap-5 lg:col-span-6">
          <Card elevated>
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ScanLine className="h-4 w-4 text-accent" strokeWidth={2} />
                  <h2 className="text-base font-semibold text-ink">Validare cod acces</h2>
                </div>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  Ora {formatHHMM(state.clockMinutes)}
                </span>
              </div>

              {/* Quick Tap Active Passes Strip for Fast Stage Demo */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-ink-secondary">
                  Selectare rapidă pass emis în sistem:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {validOrCheckedPasses.map((b) => {
                    const grp = state.groups.find((g) => g.id === b.groupId);
                    const selected =
                      codeInput.trim().toUpperCase() === b.passCode.toUpperCase();
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setCodeInput(b.passCode);
                          setPresentCount(b.partySize);
                          setFeedback(null);
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs cursor-pointer transition-colors',
                          selected
                            ? 'border-accent bg-accent-soft text-accent font-semibold'
                            : 'border-border bg-canvas text-ink hover:border-border-strong',
                        )}
                      >
                        <QrCode className="h-3 w-3" strokeWidth={1.85} />
                        <span>{b.passCode}</span>
                        <span className="font-sans text-[11px] text-ink-muted">
                          ({grp?.leaderName} · {b.status === 'checked-in' ? 'Scanat' : 'Activ'})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={handleVerify} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="pass-code-input" className="text-xs font-medium text-ink">
                    Cod Pass (ex. SR-1920)
                  </label>
                  <input
                    id="pass-code-input"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="SR-XXXX"
                    className="h-11 rounded-md border border-border-strong bg-surface px-3 font-mono text-base font-semibold uppercase tracking-wider text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                  />
                </div>

                {/* Actual Present Headcount Selector ("Three of four actually arrive") */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">
                      Persoane prezente efectiv la intrare
                    </span>
                    {matchedBooking ? (
                      <span className="font-mono text-ink-muted">
                        Rezervat: {matchedBooking.partySize} locuri
                      </span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((num) => {
                      const maxAllowed = matchedBooking?.partySize ?? 4;
                      const disabled = num > maxAllowed;
                      return (
                        <button
                          key={num}
                          type="button"
                          disabled={disabled}
                          onClick={() => setPresentCount(num)}
                          className={cn(
                            'h-10 rounded-md border font-mono text-sm font-semibold tabular-nums cursor-pointer transition-colors disabled:opacity-35 disabled:pointer-events-none',
                            presentCount === num
                              ? 'border-accent bg-accent text-white'
                              : 'border-border-strong bg-surface text-ink hover:bg-surface-subtle',
                          )}
                        >
                          {num} {num === 1 ? 'om' : 'pers'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="submit" size="lg" className="flex-1">
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                    Confirmă Check-In
                  </Button>
                  {matchedBooking?.status === 'checked-in' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      onClick={() => {
                        const res = checkInPass(matchedBooking.passCode, presentCount);
                        setFeedback(res);
                      }}
                    >
                      <RefreshCw className="h-4 w-4" strokeWidth={1.85} />
                      Testează scanare dublă
                    </Button>
                  ) : null}
                </div>
              </form>

              <AnimatePresence mode="wait">
                {feedback ? (
                  <motion.div
                    key={feedback.message}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING}
                    className={cn(
                      'flex items-start gap-2.5 rounded-lg border p-3.5 text-xs leading-relaxed',
                      feedback.accepted
                        ? 'border-success/30 bg-success-soft text-ink'
                        : feedback.duplicate
                          ? 'border-warning/40 bg-warning-soft text-ink'
                          : 'border-danger/30 bg-danger-soft text-ink',
                    )}
                  >
                    {feedback.accepted ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-success"
                        strokeWidth={2}
                      />
                    ) : feedback.duplicate ? (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                        strokeWidth={2}
                      />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" strokeWidth={2} />
                    )}
                    <span className="font-medium">{feedback.message}</span>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </CardContent>
          </Card>
        </div>

        {/* Right: Sponsor Measurement & Walk-in Honesty Report */}
        <div className="flex flex-col gap-5 lg:col-span-6">
          <Card>
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Raport Sponsor: Rezervați vs. Prezenți Verificati
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Separă strict locurile rezervate de prezența fizică la stand și de walk-ins.
                </p>
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-ink-secondary">Locuri rezervate (active + check-in)</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {metrics.totalBookedPlaces}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-ink-secondary">
                    Vizitatori prezenți efectiv (verificați cu cod)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-success">
                    {metrics.verifiedVisits}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-ink-secondary">
                    Din care veniți prin Standby / Rocadă SetRoute
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-accent">
                    {metrics.standbyRecoveredVerified} verificați ({metrics.standbyRecoveredBooked}{' '}
                    rezervați)
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-ink-secondary">Ocupate direct de Walk-ins la intrare</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {metrics.walkInDirectPlaces}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-ink-secondary">Scanări repetate blocate</span>
                  <span className="font-mono font-semibold tabular-nums text-warning">
                    {metrics.duplicateScansBlocked}
                  </span>
                </div>
              </div>

              {state.checkIns.length > 0 ? (
                <div className="flex flex-col gap-2 pt-1">
                  <span className="text-xs font-semibold text-ink">Istoric scanări la poartă</span>
                  <div className="divide-y divide-border rounded-lg border border-border bg-canvas">
                    {state.checkIns.slice(0, 6).map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-ink">{c.passCode}</span>
                          <span className="ml-2 text-ink-secondary">{c.note}</span>
                        </div>
                        <Badge
                          tone={c.accepted ? 'success' : c.duplicate ? 'warning' : 'danger'}
                        >
                          {c.accepted
                            ? `${c.presentCount}/${c.bookedCount}`
                            : c.duplicate
                              ? 'Dublură'
                              : 'Respins'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
