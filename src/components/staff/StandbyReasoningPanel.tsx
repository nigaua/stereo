import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Footprints,
  Lock,
  ShieldAlert,
  Timer,
  Users,
  XCircle,
} from 'lucide-react';
import {
  minutesToHHMM,
  type ActivitySession,
  type StandbyRequestRecord,
  type SwapOfferRecord,
} from '@/shared/types';
import { cn } from '@/lib/cn';

export interface StandbyReasoningPanelProps {
  standbyRequests: StandbyRequestRecord[];
  swapOffers: SwapOfferRecord[];
  sessions: ActivitySession[];
}

function formatStandbyStatus(status: StandbyRequestRecord['status']): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'WAITING':
      return {
        label: 'ÎN AȘTEPTARE FIFO',
        classes: 'border-night-amber/40 bg-night-amber/15 text-amber-200',
      };
    case 'OFFERED':
      return {
        label: 'OFERTĂ ACTIVĂ (120S)',
        classes: 'border-night-cobalt/45 bg-night-cobalt/18 text-blue-200',
      };
    case 'FULFILLED':
      return {
        label: 'LOC ALOCAT',
        classes: 'border-night-emerald/45 bg-night-emerald/18 text-emerald-200',
      };
    case 'CANCELLED':
    default:
      return {
        label: 'RETRAS',
        classes: 'border-white/12 bg-night-bg text-night-muted',
      };
  }
}

export function StandbyReasoningPanel({
  standbyRequests,
  swapOffers,
  sessions,
}: StandbyReasoningPanelProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const pendingOffers = swapOffers.filter((o) => o.status === 'PENDING');
  const resolvedOffers = [...swapOffers]
    .filter((o) => o.status !== 'PENDING')
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  useEffect(() => {
    if (pendingOffers.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [pendingOffers.length]);

  const fifoRequests = [...standbyRequests]
    .filter((r) => r.status !== 'CANCELLED')
    .sort((a, b) => a.createdAtMs - b.createdAtMs);

  const sessionLabel = (sessionId: string): string => {
    const s = sessions.find((item) => item.id === sessionId);
    if (!s) return sessionId;
    return `${s.boothZone} (${minutesToHHMM(s.startTime)})`;
  };

  return (
    <section
      data-testid="standby-reasoning-panel"
      className="rounded-2xl border border-white/10 bg-night-surface p-4 sm:p-5 shadow-md space-y-5"
    >
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div>
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-night-cobalt" />
            <h2 className="text-base font-semibold tracking-[-0.015em] text-night-ink">
              Motor Redistribuire, Coadă Standby &amp; Matematică Rute Live
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-night-secondary">
            Ordine FIFO, evaluări pietonale pentru ambele standuri și tranzacții atomice cu dublă confirmare (120s).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
          <span className="rounded-lg border border-white/12 bg-night-elevated px-2.5 py-1 text-night-secondary">
            Standby: <strong className="text-night-ink">{fifoRequests.length}</strong>
          </span>
          <span
            className={cn(
              'rounded-lg border px-2.5 py-1 font-semibold',
              pendingOffers.length > 0
                ? 'border-night-amber/50 bg-night-amber/18 text-amber-200'
                : 'border-white/12 bg-night-elevated text-night-secondary',
            )}
          >
            Swap activ: {pendingOffers.length}
          </span>
        </div>
      </div>

      {/* 1. Active PENDING Swap Offers */}
      {pendingOffers.length > 0 ? (
        <div className="space-y-3">
          {pendingOffers.map((offer) => {
            const secondsLeft = Math.max(
              0,
              Math.ceil((offer.expiresAtMs - nowMs) / 1000),
            );

            return (
              <div
                key={offer.id}
                data-testid={`pending-swap-card-${offer.id}`}
                className="rounded-xl border-2 border-night-amber/55 bg-night-amber/[0.08] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-night-amber/50 bg-night-amber/20 px-2.5 py-0.5 text-xs font-semibold text-amber-100">
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      {offer.kind === 'ONE_HOP_SWAP'
                        ? '1-HOP VOLUNTARY SWAP · DUBLĂ CONFIRMARE'
                        : 'ALOCARE DIRECTĂ STANDBY'}
                    </span>
                    <span className="font-mono text-xs text-night-secondary">
                      {sessionLabel(offer.openedSessionId)}
                      {offer.openedSessionId !== offer.targetSessionId
                        ? ` ⇄ ${sessionLabel(offer.targetSessionId)}`
                        : ''}
                    </span>
                  </div>

                  <span
                    data-testid={`offer-countdown-${offer.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-night-amber/50 bg-night-bg/90 px-3 py-1 font-mono text-sm font-bold text-amber-200 tabular-nums"
                  >
                    <Timer className="h-4 w-4 text-night-amber" />
                    {secondsLeft}s rămase
                  </span>
                </div>

                {/* Dual-Consent Offer A + Offer B Grid */}
                <div
                  className={cn(
                    'grid gap-3',
                    offer.kind === 'ONE_HOP_SWAP' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1',
                  )}
                >
                  {offer.kind === 'ONE_HOP_SWAP' ? (
                    <div className="rounded-lg border border-white/12 bg-night-surface/95 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-night-ink">
                          Oferta A · Grup Flexibil ({offer.flexGroupName} ·{' '}
                          <span className="font-mono text-night-amber">
                            #{offer.flexPassCode}
                          </span>
                          )
                        </span>
                        <span
                          className={cn(
                            'rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold',
                            offer.flexAccepted
                              ? 'border-night-emerald/45 bg-night-emerald/18 text-emerald-200'
                              : 'border-night-amber/40 bg-night-amber/15 text-amber-200',
                          )}
                        >
                          {offer.flexAccepted ? 'ACCEPTAT ✓' : 'AȘTEAPTĂ CONFIRMARE'}
                        </span>
                      </div>

                      {offer.offerATextRo ? (
                        <p className="text-xs leading-relaxed text-night-secondary">
                          {offer.offerATextRo}
                        </p>
                      ) : null}

                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-200/95">
                        <Lock className="h-3.5 w-3.5 shrink-0 text-night-amber" />
                        <span>
                          Rezervarea #{offer.flexPassCode} rămâne ACTIVĂ și PROTEJATĂ până confirmă ambele grupuri.
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-lg border border-white/12 bg-night-surface/95 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-night-ink">
                        {offer.kind === 'ONE_HOP_SWAP' ? 'Oferta B · ' : 'Ofertă · '}
                        Grup Standby ({offer.standbyGroupName})
                      </span>
                      <span
                        className={cn(
                          'rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold',
                          offer.standbyAccepted
                            ? 'border-night-emerald/45 bg-night-emerald/18 text-emerald-200'
                            : 'border-night-amber/40 bg-night-amber/15 text-amber-200',
                        )}
                      >
                        {offer.standbyAccepted ? 'ACCEPTAT ✓' : 'AȘTEAPTĂ CONFIRMARE'}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-night-secondary">
                      {offer.offerBTextRo}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* 2. FIFO Standby Queue & Dual-Booth Feasibility Reasoning */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-night-secondary uppercase">
            Coadă Standby în ordine FIFO &amp; Evaluări Standuri
          </h3>
        </div>

        {fifoRequests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/12 bg-night-bg/60 p-5 text-center">
            <p className="text-xs text-night-secondary">
              Nicio cerere în standby în acest moment. Când un grup solicită standby din <code className="text-night-ink">/app</code>, calculele de mers pe jos pentru <strong className="text-night-ink">West Booth (19:20)</strong> și <strong className="text-night-ink">East Booth (19:50)</strong> apar aici în timp real.
            </p>
          </div>
        ) : (
          fifoRequests.map((req, index) => {
            const statusMeta = formatStandbyStatus(req.status);
            return (
              <div
                key={req.id}
                data-testid={`standby-request-card-${req.id}`}
                className="rounded-xl border border-white/12 bg-night-elevated/70 p-4 space-y-3.5"
              >
                {/* Standby Group Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-night-cobalt/35 bg-night-cobalt/15 px-2 py-0.5 font-mono text-xs font-bold text-blue-200 tabular-nums">
                        #{index + 1} FIFO
                      </span>
                      <span className="text-sm font-semibold text-night-ink">
                        {req.groupName}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-night-bg/80 px-2 py-0.5 font-mono text-xs text-night-ink tabular-nums">
                        <Users className="h-3 w-3 text-night-cobalt" />
                        {req.groupSize} pers.
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-night-secondary font-mono tabular-nums">
                      <span>Origine: {req.originZone}</span>
                      <span>
                        Disponibil: {minutesToHHMM(req.availableFrom)}
                        {req.stayUntilEnd ? ' (final set)' : ''}
                      </span>
                      {req.nextStage !== null ? (
                        <span>
                          Următor: {req.nextStage}
                          {req.nextShowTime !== null
                            ? ` (${minutesToHHMM(req.nextShowTime)})`
                            : ''}
                          {req.targetArrival !== null
                            ? ` · Țintă ${minutesToHHMM(req.targetArrival)} (${req.bufferMinutes}m rezervă)`
                            : ''}
                        </span>
                      ) : (
                        <span>Fără concert următor</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {req.assignedPassCode ? (
                      <span className="rounded-md border border-night-emerald/45 bg-night-emerald/15 px-2.5 py-1 font-mono text-xs font-bold text-emerald-100">
                        Pass #{req.assignedPassCode}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        'rounded-md border px-2.5 py-1 font-mono text-xs font-semibold',
                        statusMeta.classes,
                      )}
                    >
                      {statusMeta.label}
                    </span>
                  </div>
                </div>

                {/* Live Backend Evaluations for BOTH West Booth (19:20) and East Booth (19:50) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {req.evaluations.map((ev) => {
                    const isEligible = ev.eligible;
                    return (
                      <div
                        key={ev.sessionId}
                        data-testid={`standby-eval-${req.id}-${ev.sessionId}`}
                        className={cn(
                          'rounded-lg border p-3 space-y-2',
                          !isEligible
                            ? 'border-night-coral/35 bg-night-coral/[0.06]'
                            : ev.isOpen
                              ? 'border-night-emerald/40 bg-night-emerald/[0.08]'
                              : 'border-night-amber/35 bg-night-surface/95',
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-night-ink">
                              {ev.boothZone}
                            </span>
                            <span className="font-mono text-xs text-night-secondary tabular-nums">
                              ({minutesToHHMM(ev.startTime)} – {minutesToHHMM(ev.endTime)})
                            </span>
                          </div>

                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                              !isEligible
                                ? 'border-night-coral/45 bg-night-coral/15 text-red-200'
                                : ev.isOpen
                                  ? 'border-night-emerald/45 bg-night-emerald/15 text-emerald-200'
                                  : 'border-night-amber/45 bg-night-amber/15 text-amber-200',
                            )}
                          >
                            {!isEligible ? (
                              <>
                                <XCircle className="h-3 w-3" />
                                RESPINS{ev.rejectionStep ? ` · ${ev.rejectionStep}` : ''}
                              </>
                            ) : ev.isOpen ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                ELIGIBIL · LIBER ({ev.remainingPlaces}/{ev.capacity})
                              </>
                            ) : (
                              <>
                                <Clock className="h-3 w-3" />
                                ELIGIBIL · {ev.bookedPlaces}/{ev.capacity} OCUPAT
                              </>
                            )}
                          </span>
                        </div>

                        {ev.routeTimelineRo ? (
                          <div className="flex items-start gap-1.5 rounded-md border border-white/10 bg-night-bg/75 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-night-ink tabular-nums">
                            <Footprints className="mt-0.5 h-3.5 w-3.5 shrink-0 text-night-cobalt" />
                            <span>{ev.routeTimelineRo}</span>
                          </div>
                        ) : null}

                        <p
                          className={cn(
                            'text-xs leading-relaxed',
                            !isEligible ? 'text-red-200/95' : 'text-night-secondary',
                          )}
                        >
                          {ev.explanationRo}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 3. Recent Completed / Withdrawn / Declined Swap History */}
      {resolvedOffers.length > 0 ? (
        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <h3 className="text-xs font-semibold tracking-wide text-night-secondary uppercase">
            Jurnal Tranzacții Swap &amp; Protecție Rezervări
          </h3>

          <div className="space-y-2">
            {resolvedOffers.slice(0, 6).map((offer) => {
              const isCompleted = offer.status === 'COMPLETED';
              return (
                <div
                  key={offer.id}
                  data-testid={`resolved-swap-card-${offer.id}`}
                  className={cn(
                    'rounded-xl border p-3.5 space-y-1.5',
                    isCompleted
                      ? 'border-night-emerald/40 bg-night-emerald/[0.07]'
                      : 'border-night-coral/35 bg-night-coral/[0.07]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 text-night-emerald" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-night-coral" />
                      )}
                      <span className="text-xs font-semibold text-night-ink">
                        {offer.kind === 'ONE_HOP_SWAP'
                          ? `${offer.flexGroupName ?? 'Grup Flex'} (#${offer.flexPassCode}) ⇄ ${offer.standbyGroupName}`
                          : `Alocare Directă · ${offer.standbyGroupName}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      {isCompleted && offer.newFlexPassCode && offer.newStandbyPassCode ? (
                        <span className="rounded border border-night-emerald/35 bg-night-bg/80 px-2 py-0.5 text-emerald-200">
                          #{offer.flexPassCode} → #{offer.newFlexPassCode} · Standby → #
                          {offer.newStandbyPassCode}
                        </span>
                      ) : null}

                      <span
                        className={cn(
                          'rounded border px-2 py-0.5 font-semibold',
                          isCompleted
                            ? 'border-night-emerald/45 bg-night-emerald/20 text-emerald-100'
                            : 'border-night-coral/45 bg-night-coral/20 text-red-100',
                        )}
                      >
                        {offer.status}
                        {offer.resolutionCode && offer.resolutionCode !== offer.status
                          ? ` · ${offer.resolutionCode}`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {offer.explanationRo ? (
                    <p className="text-xs leading-relaxed text-night-ink/90">
                      {offer.explanationRo}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
