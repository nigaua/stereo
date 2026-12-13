import { Brand } from './Wordmark';
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { X } from 'lucide-react';
import {
  formatFestivalMinutes,
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  STAGE_ANCHORS,
  type LiveVenue,
} from '@/data/mockVenues';
import { resolveCrewFlowWindow, computeFlowStopTiming } from '@/core/solver/feasibility';
import type {
  BookingPass,
  FestivalStateSnapshot,
  FlowQueuePass,
  StandbyRequest,
  SwapEscrow,
} from '@/core/domain/types';
import { sendFestivalCommand } from '@/hooks/useFestivalStore';
import {
  IconBell,
  IconCheck,
  IconClock,
  IconPin,
  IconRefresh,
  IconTicket,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

export interface QueueRerouteAlert {
  flowPassId: string;
  passCode: string;
  oldVenue: LiveVenue;
  newVenue: LiveVenue;
  minutesSaved: number;
}

export function computeQueueRerouteAlerts(
  flowPasses: readonly FlowQueuePass[],
  venues: readonly LiveVenue[],
  snapshot?: FestivalStateSnapshot,
): QueueRerouteAlert[] {
  const byId = new Map(venues.map((v) => [v.id, v]));
  const alerts: QueueRerouteAlert[] = [];

  for (const fp of flowPasses) {
    if (fp.status !== 'ACTIVE') continue;
    const enRoute = fp.stops.filter((s) => s.status === 'EN_ROUTE');
    if (enRoute.length === 0) continue;

    const last = fp.stops.filter((s) => s.status === 'CHECKED_IN').at(-1);
    const startCoords =
      (last && byId.get(last.venueId)?.coords) || getZoneAnchor(fp.originAnchorId).coords;
    const crew = snapshot?.crews[fp.crewId];
    const latest =
      crew && snapshot
        ? resolveCrewFlowWindow({
            crew,
            effectiveClockMin: snapshot.effectiveClockMin,
            effectiveLineup: snapshot.effectiveLineup,
          })
        : null;
    const available =
      latest?.nextConcertSet?.stage === fp.nextStage
        ? latest.usableBudgetMinutes
        : fp.targetArrivalMin != null && snapshot
          ? fp.targetArrivalMin - snapshot.effectiveClockMin
          : fp.usableBudgetMinutes;

    const nextStageCoords = fp.nextStage ? STAGE_ANCHORS[fp.nextStage].coords : null;

    const calcTotal = (list: readonly LiveVenue[]): number => {
      let prev = startCoords;
      let total = 0;
      for (const v of list) {
        total += getWalkMinutesBetweenCoords(prev, v.coords);
        total += computeFlowStopTiming(v, fp.partySize).totalStayMinutes;
        prev = v.coords;
      }
      if (nextStageCoords) {
        total += getWalkMinutesBetweenCoords(prev, nextStageCoords);
      }
      return total;
    };

    const currentVenues: LiveVenue[] = [];
    for (const st of enRoute) {
      const v = byId.get(st.venueId);
      if (!v) continue;
      // Exclude our own partySize so we never trigger a queue alert against ourselves
      currentVenues.push({
        ...v,
        virtualQueue: Math.max(0, v.virtualQueue - fp.partySize),
      });
    }
    if (currentVenues.length === 0) continue;

    const currentTotal = calcTotal(currentVenues);
    const exceedsBudget = available !== null && currentTotal > available;
    const highQueueWait = currentVenues.some(
      (v) => computeFlowStopTiming(v, fp.partySize).queueWaitMinutes >= 9,
    );
    if (!exceedsBudget && !highQueueWait && currentVenues.every((v) => v.isLive)) continue;

    const inRouteIds = new Set(fp.stops.map((s) => s.venueId));
    let best: QueueRerouteAlert | null = null;
    let bestSaved = exceedsBudget ? 0 : 5;

    for (let i = 0; i < currentVenues.length; i++) {
      const oldV = currentVenues[i];
      const alts = venues.filter(
        (v) =>
          v.isLive &&
          v.serviceMode === 'PARALLEL_STATIONS' &&
          v.category === oldV.category &&
          !inRouteIds.has(v.id),
      );
      for (const alt of alts) {
        const swapped = currentVenues.map((v, idx) => (idx === i ? alt : v));
        const alternativeTime = calcTotal(swapped);
        if (available !== null && alternativeTime > available) continue;
        const saved = currentTotal - alternativeTime;
        if (saved > bestSaved) {
          bestSaved = saved;
          best = {
            flowPassId: fp.id,
            passCode: fp.passCode,
            oldVenue: oldV,
            newVenue: alt,
            minutesSaved: saved,
          };
        }
      }
    }

    if (best) alerts.push(best);
  }

  return alerts;
}

export async function confirmReroute(alert: QueueRerouteAlert, crewId: string) {
  const res = await fetch('/api/festival', { cache: 'no-store' });
  if (!res.ok) throw Error('Nu am putut verifica ruta.');
  const snapshot: FestivalStateSnapshot = await res.json();
  const fp = snapshot.flowPasses[alert.flowPassId];
  if (
    !fp ||
    fp.crewId !== crewId ||
    !computeQueueRerouteAlerts([fp], snapshot.venues, snapshot).some(
      (a) => a.newVenue.id === alert.newVenue.id && a.oldVenue.id === alert.oldVenue.id,
    )
  )
    throw Error('Condițiile s-au schimbat. Verifică ruta curentă.');
  return sendFestivalCommand({
    type: 'REROUTE_FLOW_PASS',
    flowPassId: fp.id,
    actorCrewId: crewId,
    oldVenueId: alert.oldVenue.id,
    newVenueId: alert.newVenue.id,
  });
}
export function FanPassesHeaderButton({
  totalCount,
  hasPendingOffer,
  onClick,
}: {
  totalCount: number;
  hasPendingOffer: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      id="my-passes-btn"
      onClick={onClick}
      className={cn(
        'sticker inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-2.5 text-[12px] font-extrabold whitespace-nowrap transition-transform active:scale-95 cursor-pointer sm:px-3 sm:text-[13px]',
        hasPendingOffer
          ? 'bg-arrow text-ink'
          : totalCount > 0
            ? 'bg-ultramarine text-paper'
            : 'bg-paper text-ink',
      )}
    >
      <IconTicket size={15} />
      <span>Bilete</span>
      {totalCount > 0 || hasPendingOffer ? (
        <span
          className={cn(
            'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 font-mono text-[11px] font-bold tabular-nums',
            hasPendingOffer ? 'bg-ink text-arrow' : 'bg-paper text-ink',
          )}
        >
          {hasPendingOffer ? '!' : totalCount}
        </span>
      ) : null}
    </button>
  );
}

export interface FanQuickNotificationsAndPassesProps {
  crewId: string;
  snapshot: FestivalStateSnapshot;
  myBookings: readonly BookingPass[];
  myFlowPasses: readonly FlowQueuePass[];
  myStandbyRequests: readonly StandbyRequest[];
  myPendingEscrows: readonly SwapEscrow[];
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  onEndComparison: () => void;
  comparing?: string;
  onExplore: () => void;
  onFocusVenueOnMap: (venueId: string) => void;
}

export function FanQuickNotificationsAndPasses({
  crewId,
  snapshot,
  myBookings,
  myFlowPasses,
  myStandbyRequests,
  myPendingEscrows,
  drawerOpen,
  onCloseDrawer,
  onEndComparison,
  comparing,
  onExplore,
  onFocusVenueOnMap,
}: FanQuickNotificationsAndPassesProps) {
  const motionKit = useBrandMotion();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);
  const [dismissedReroutes, setDismissedReroutes] = useState<string[]>([]);

  useEffect(() => {
    if (!quickFeedback) return;
    const t = window.setTimeout(() => setQuickFeedback(null), 4500);
    return () => window.clearTimeout(t);
  }, [quickFeedback]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, onCloseDrawer]);

  const queueReroutes = useMemo(
    () =>
      computeQueueRerouteAlerts(myFlowPasses, snapshot.venues, snapshot).filter(
        (a) => !dismissedReroutes.includes(`${a.flowPassId}:${a.newVenue.id}`),
      ),
    [myFlowPasses, snapshot, dismissedReroutes],
  );

  const handleOfferDecision = async (escrowId: string, decision: 'ACCEPT' | 'DECLINE') => {
    if (busyKey) return;
    setBusyKey(`esc:${escrowId}`);
    try {
      const res = await sendFestivalCommand({
        type: 'RESPOND_ESCROW',
        escrowId,
        crewId,
        decision,
      });
      if (res.ok) {
        setQuickFeedback(res.messageRo);
      }
    } catch (err) {
      setQuickFeedback(err instanceof Error ? err.message : 'Nu s-a putut salva răspunsul.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRerouteQueue = async (alert: QueueRerouteAlert) => {
    if (busyKey) return;
    setBusyKey(`rr:${alert.flowPassId}`);
    try {
      const res = await confirmReroute(alert, crewId);
      if (res.ok) {
        onEndComparison();
        setQuickFeedback(`Traseu actualizat pe ${alert.newVenue.name}!`);
      }
    } catch (err) {
      setQuickFeedback(err instanceof Error ? err.message : 'Nu s-a putut schimba oprirea.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (busyKey) return;
    setBusyKey(`cb:${bookingId}`);
    try {
      await sendFestivalCommand({
        type: 'CANCEL_BOOKING',
        bookingId,
        actorCrewId: crewId,
      });
      setQuickFeedback('Rezervarea a fost eliberată.');
    } catch (err) {
      setQuickFeedback(err instanceof Error ? err.message : 'Nu s-a putut anula.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelStandby = async (standbyRequestId: string) => {
    if (busyKey) return;
    setBusyKey(`cs:${standbyRequestId}`);
    try {
      await sendFestivalCommand({
        type: 'CANCEL_STANDBY',
        standbyRequestId,
        actorCrewId: crewId,
      });
      setQuickFeedback('Ai ieșit de pe lista de așteptare.');
    } catch {
      // Ignore
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelFlow = async (flowPassId: string) => {
    if (busyKey) return;
    setBusyKey(`cf:${flowPassId}`);
    try {
      await sendFestivalCommand({
        type: 'CANCEL_FLOW_PASS',
        flowPassId,
        actorCrewId: crewId,
      });
      setQuickFeedback('Tichetul de coadă a fost anulat.');
    } catch {
      // Ignore
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <>
      {/* Effortless, zero-jargon Quick Notifications right below header */}
      <div className="fan-updates space-y-2.5" aria-live="polite">
        <AnimatePresence initial={false}>
          {myPendingEscrows.map((escrow) => {
            const myHop = escrow.hops.find((h) => h.crewId === crewId);
            if (!myHop) return null;
            const alreadyAccepted = myHop.consent === 'ACCEPTED';
            const isEarlierMove = myHop.role === 'RELOCATING_BOOKING';

            return (
              <motion.div
                key={escrow.id}
                data-testid={`quick-offer-banner-${escrow.id}`}
                initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="sticker overflow-hidden bg-paper p-3.5 text-ink"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-arrow text-ink">
                    <IconBell size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-snug font-extrabold">
                      {isEarlierMove
                        ? 'S-a eliberat un loc mai devreme!'
                        : 'S-a eliberat un loc pentru voi!'}
                    </p>
                    <p className="mt-0.5 text-[14px] leading-snug font-semibold text-ink-2">
                      {isEarlierMove ? (
                        <>
                          Vrei să treci la{' '}
                          <strong className="text-ink">
                            {myHop.toVenueName} · {myHop.toSessionStartHHMM}–{myHop.toSessionEndHHMM}
                          </strong>
                          ?{' '}
                          <span className="text-[12px] text-ink-3">
                            (Biletul tău actual rămâne valabil până confirmi.)
                          </span>
                        </>
                      ) : (
                        <>
                          <strong className="text-ink">
                            {myHop.toVenueName} · {myHop.toSessionStartHHMM}–{myHop.toSessionEndHHMM}
                          </strong>{' '}
                          ({myHop.partySize} pers.) — încape la timp înainte de concert.
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {alreadyAccepted ? (
                  <div className="mt-3 flex items-center gap-2 rounded-[10px] bg-arrow-soft px-3 py-2.5 text-[13px] font-extrabold text-ink">
                    <LiveBeacon live className="bg-arrow-deep" />
                    <span>Confirmat de tine · finalizăm locul...</span>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid={`accept-offer-btn-${escrow.id}`}
                      disabled={busyKey !== null}
                      onClick={() => void handleOfferDecision(escrow.id, 'ACCEPT')}
                      className="road-sign sign-green inline-flex min-h-[46px] items-center justify-center gap-1.5 px-3 text-[14px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      <IconCheck size={16} />
                      <span>Acceptă</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`decline-offer-btn-${escrow.id}`}
                      disabled={busyKey !== null}
                      onClick={() => void handleOfferDecision(escrow.id, 'DECLINE')}
                      className="road-sign sign-paper inline-flex min-h-[46px] items-center justify-center px-3 text-[14px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      Refuză
                    </button>
                  </div>
                )}
              </motion.div>
            );
          })}

          {queueReroutes.map((alert) => (
            <motion.div
              key={`${alert.flowPassId}:${alert.newVenue.id}`}
              initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              data-comparing={comparing === alert.newVenue.id}
              className="sticker bg-pink-soft p-3.5 text-ink"
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink">
                  <IconRefresh size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-snug font-extrabold">
                    Schimbare pe traseu · {alert.oldVenue.name}
                  </p>
                  <p className="mt-0.5 text-[13px] font-semibold text-ink-2">
                    Schimbi pe <strong className="text-ink">{alert.newVenue.name}</strong> și câștigi ~
                    {alert.minutesSaved} min?
                    {comparing === alert.newVenue.id ? (
                      <span className="compare-legend">
                        <span>● Ruta ta</span>
                        <span>● Alternativa</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="block underline mt-2"
                        onClick={() => onFocusVenueOnMap(alert.newVenue.id)}
                      >
                        Compară pe hartă ↗
                      </button>
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleRerouteQueue(alert)}
                  className="road-sign sign-green inline-flex min-h-[44px] items-center justify-center px-3 text-[13px] font-extrabold cursor-pointer active:scale-95"
                >
                  Acceptă ruta
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onEndComparison();
                    setDismissedReroutes((prev) => [
                      ...prev,
                      `${alert.flowPassId}:${alert.newVenue.id}`,
                    ]);
                  }}
                  className="road-sign sign-paper inline-flex min-h-[44px] items-center justify-center px-3 text-[13px] font-extrabold cursor-pointer active:scale-95"
                >
                  Păstrează
                </button>
              </div>
            </motion.div>
          ))}

          {quickFeedback ? (
            <motion.div
              key="quick-feedback"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              role="status"
              className="flex items-center justify-between gap-2 rounded-[12px] border-2 border-ink bg-arrow-soft px-3.5 py-2.5 text-[13px] font-extrabold text-ink"
            >
              <span>{quickFeedback}</span>
              <button
                type="button"
                aria-label="Închide mesajul"
                onClick={() => setQuickFeedback(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-ink/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Clean "Biletele Mele" Slide-Over Drawer */}
      <AnimatePresence>
        {drawerOpen ? (
          <motion.div
            key="fan-passes-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fan-passes-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-3 backdrop-blur-[2px] sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) onCloseDrawer();
            }}
          >
            <motion.div
              initial={motionKit.reduced ? { opacity: 0 } : { y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={motionKit.reduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              className="sticker max-h-[86dvh] w-full max-w-md overflow-y-auto bg-paper p-5 text-ink"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="fan-passes-title" className="text-[20px] font-extrabold">
                  Biletele mele
                </h2>
                <button
                  type="button"
                  aria-label="Închide"
                  onClick={onCloseDrawer}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-paper-dim text-ink cursor-pointer active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={2.75} />
                </button>
              </div>

              {myBookings.length === 0 && myFlowPasses.length === 0 && myStandbyRequests.length === 0 ? (
                <div className="wallet-empty">
                  <div className="wallet-pass" aria-hidden="true">
                    <div>
                      <Brand />
                      <i className="ticket-stripes" />
                    </div>
                    <strong>NIBIRU</strong>
                    <span>Costinești, RO</span>
                  </div>
                  <h3>Nu ai încă bilete active</h3>
                  <p>Alege o oprire pe hartă. După confirmare, codul tău apare aici.</p>
                  <button className="sr-action" onClick={onExplore}>
                    Explorează harta ↗
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {/* Confirmed Session Passes */}
                  {myBookings.map((bk) => {
                    const sess = snapshot.sessions[bk.sessionId];
                    return (
                      <div
                        key={bk.id}
                        data-testid={`pass-card-${bk.passCode}`}
                        className="ticket-stub space-y-3 bg-paper p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-[6px] bg-arrow px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                              {bk.status === 'CHECKED_IN' ? 'Intrat · Verificat' : 'Loc Rezervat'}
                            </span>
                            <h3 className="mt-1.5 text-[18px] leading-tight font-extrabold">
                              {bk.venueName}
                            </h3>
                            {sess ? (
                              <p className="mt-0.5 font-mono text-[14px] font-bold text-ink-2 tabular-nums">
                                {sess.startHHMM} – {sess.endHHMM} · {bk.partySize} pers.
                                <span className="block text-[12px] font-semibold text-ink-3">
                                  Prezintă-te până la {sess.cutoffHHMM}
                                </span>
                              </p>
                            ) : null}
                          </div>
                          <span className="shrink-0 rounded-[8px] border-2 border-ink bg-paper-dim px-2.5 py-1 font-mono text-[13px] font-bold whitespace-nowrap">
                            {bk.passCode}
                          </span>
                        </div>

                        {bk.scheduleWarningRo ? (
                          <div className="rounded-[10px] border border-ink bg-pink-soft px-3 py-2 text-[12px] font-bold text-ink">
                            Atenție la orar: {bk.scheduleWarningRo}
                          </div>
                        ) : null}

                        <div className="flex items-center justify-center rounded-[12px] border-2 border-ink bg-white p-3">
                          <QRCodeSVG
                            value={bk.passCode}
                            size={164}
                            marginSize={4}
                            bgColor="#FFFFFF"
                            fgColor="#141414"
                            level="M"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onCloseDrawer();
                              onFocusVenueOnMap(bk.venueId);
                            }}
                            className="road-sign sign-blue inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer"
                          >
                            <IconPin size={15} />
                            <span>Arată pe hartă</span>
                          </button>
                          {bk.status === 'CONFIRMED' ? (
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => void handleCancelBooking(bk.id)}
                              className="road-sign sign-paper inline-flex min-h-[44px] items-center justify-center px-3 text-[13px] font-extrabold text-pink-deep cursor-pointer"
                            >
                              Eliberează locul
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}

                  {/* Active Queue Fast-Passes */}
                  {myFlowPasses.map((fp) => (
                    <div key={fp.id} className="ticket-stub space-y-3 bg-paper p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-ultramarine px-2 py-0.5 font-mono text-[11px] font-bold text-paper uppercase">
                            Traseu Coadă
                          </span>
                          <h3 className="mt-1.5 text-[17px] leading-snug font-extrabold">
                            {fp.stops.map((s) => s.venueName).join(' → ')}
                          </h3>
                          <p className="mt-0.5 font-mono text-[12px] font-semibold text-ink-2">
                            {fp.partySize} pers.
                            {fp.targetArrivalMin !== null
                              ? ` · Țintă scenă ${formatFestivalMinutes(fp.targetArrivalMin)}`
                              : ''}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-[8px] border-2 border-ink bg-paper-dim px-2.5 py-1 font-mono text-[13px] font-bold whitespace-nowrap">
                          {fp.passCode}
                        </span>
                      </div>

                      <div className="flex items-center justify-center rounded-[12px] border-2 border-ink bg-white p-3">
                        <QRCodeSVG
                          value={fp.passCode}
                          size={164}
                          marginSize={4}
                          bgColor="#FFFFFF"
                          fgColor="#141414"
                          level="M"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onCloseDrawer();
                            if (fp.stops[0]) onFocusVenueOnMap(fp.stops[0].venueId);
                          }}
                          className="road-sign sign-blue inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer"
                        >
                          <IconPin size={15} />
                          <span>Arată pe hartă</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleCancelFlow(fp.id)}
                          className="road-sign sign-paper inline-flex min-h-[44px] items-center justify-center px-3 text-[13px] font-extrabold text-pink-deep cursor-pointer"
                        >
                          Anulează
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Waiting Standby Requests */}
                  {myStandbyRequests.map((req) => {
                    const groupLabel =
                      req.equivalenceGroup === 'video-booth'
                        ? 'Music Video Booth (West & East)'
                        : req.equivalenceGroup === 'vr-arena'
                          ? 'VR Laser Arena'
                          : req.equivalenceGroup === 'giant-wheel'
                            ? 'Nibiru Giant Wheel'
                            : req.equivalenceGroup === 'sneaker-custom'
                              ? 'Custom Sneaker Bar'
                              : req.equivalenceGroup;
                    return (
                      <div
                        key={req.id}
                        className="rounded-[14px] border-2 border-ink bg-ultramarine-soft p-3.5 text-ink"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold text-ultramarine-deep uppercase">
                              <IconClock size={12} />
                              În așteptare ({req.partySize} pers.)
                            </span>
                            <h3 className="mt-0.5 text-[16px] font-extrabold">{groupLabel}</h3>
                            <p className="mt-0.5 text-[13px] font-medium text-ink-2">
                              Te anunțăm cu o notificare rapidă imediat ce se eliberează o tură care îți
                              încape în program.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleCancelStandby(req.id)}
                          className="mt-3 inline-flex min-h-[40px] items-center justify-center rounded-[8px] border-[1.5px] border-ink bg-paper px-3 text-[12px] font-extrabold text-ink cursor-pointer"
                        >
                          Oprește așteptarea
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
