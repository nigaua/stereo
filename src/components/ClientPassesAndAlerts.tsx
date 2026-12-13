import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowRight, X } from 'lucide-react';
import {
  FESTIVAL_ZONE_OPTIONS,
  formatFestivalMinutes,
  getZoneAnchor,
  type ActiveRoute,
  type FestivalZoneId,
  type LiveVenue,
  type SlotBooking,
  type SlotStandbyRequest,
  type SwapOffer,
} from '@/data/mockVenues';
import {
  cancelActiveRoute,
  cancelSlotBooking,
  cancelSlotStandby,
  rerouteActiveRoute,
  respondToSwapOffer,
  updateSlotBooking,
} from '@/hooks/useLiveVenues';
import { evaluateSmartRerouteSuggestions } from '@/utils/routeCalculator';
import {
  loadDismissedOfferIds,
  saveDismissedOfferIds,
} from '@/lib/clientSession';
import { FlipNumber } from '@/components/brand/Brand';
import {
  IconArrowRoute,
  IconBell,
  IconCalendar,
  IconCheck,
  IconLock,
  IconPin,
  IconRefresh,
  IconStage,
  IconStop,
  IconSwap,
  IconTicket,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

export interface ClientPassesAndAlertsProps {
  clientId: string;
  venues: LiveVenue[];
  myRoutes: ActiveRoute[];
  mySlotBookings: SlotBooking[];
  myStandbyRequests: SlotStandbyRequest[];
  myOffers: SwapOffer[];
  lockedSwapSlotIds: string[];
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onFocusVenueOnMap: (venueId: string) => void;
}

export function ClientPassesAndAlerts({
  clientId,
  venues,
  myRoutes,
  mySlotBookings,
  myStandbyRequests,
  myOffers,
  lockedSwapSlotIds,
  drawerOpen,
  onOpenDrawer,
  onCloseDrawer,
  onFocusVenueOnMap,
}: ClientPassesAndAlertsProps) {
  const motionKit = useBrandMotion();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>(loadDismissedOfferIds);

  useEffect(() => {
    saveDismissedOfferIds(dismissedIds);
  }, [dismissedIds]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, onCloseDrawer]);

  const committedOfferSignature = useMemo(
    () =>
      myOffers
        .filter((o) => o.status === 'COMMITTED')
        .map((o) => o.id)
        .join(','),
    [myOffers],
  );

  useEffect(() => {
    if (committedOfferSignature) {
      setActionNotice(null);
    }
  }, [committedOfferSignature]);

  const dismissedSet = useMemo(() => new Set(dismissedIds), [dismissedIds]);
  const lockedSwapSet = useMemo(() => new Set(lockedSwapSlotIds), [lockedSwapSlotIds]);

  const activeRoutes = useMemo(
    () => myRoutes.filter((r) => r.status === 'ACTIVE'),
    [myRoutes],
  );
  const activeSlotBookings = useMemo(
    () => mySlotBookings.filter((b) => b.status === 'ACTIVE' || b.status === 'CHECKED_IN'),
    [mySlotBookings],
  );
  const activeStandby = useMemo(
    () => myStandbyRequests.filter((s) => s.status === 'WAITING' || s.status === 'OFFERED'),
    [myStandbyRequests],
  );

  const visibleOffers = useMemo(
    () =>
      myOffers.filter(
        (o) => o.status === 'PENDING' || !dismissedSet.has(o.id),
      ),
    [myOffers, dismissedSet],
  );

  const rerouteSuggestions = useMemo(
    () => evaluateSmartRerouteSuggestions({ activeRoutes, venues }),
    [activeRoutes, venues],
  );

  const dismissOffer = (offerId: string) => {
    setDismissedIds((prev) => (prev.includes(offerId) ? prev : [...prev, offerId]));
  };

  const handleRespondOffer = async (offer: SwapOffer, accept: boolean) => {
    if (busyKey) return;
    setBusyKey(`offer:${offer.id}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await respondToSwapOffer(offer.id, { clientId, accept });
      setActionNotice(res.messageRo);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut procesa răspunsul.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleReroute = async (
    passCode: string,
    oldVenueId: string,
    newVenueId: string,
    newVenueName: string,
  ) => {
    if (busyKey) return;
    setBusyKey(`reroute:${passCode}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await rerouteActiveRoute(passCode, {
        clientId,
        oldVenueId,
        newVenueId,
      });
      setActionNotice(
        `Rerutat spre ${newVenueName}! Cod nou unic #${res.route.passCode} (vechiul #${res.oldPassCode} invalidat).`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Rerutarea a eșuat.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleFlexible = async (booking: SlotBooking, openToEarlier: boolean) => {
    if (busyKey) return;
    setBusyKey(`flex:${booking.id}`);
    setActionError(null);
    try {
      await updateSlotBooking(booking.id, { clientId, openToEarlier });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut actualiza preferința.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleChangeZone = async (booking: SlotBooking, currentZone: FestivalZoneId) => {
    if (busyKey) return;
    setBusyKey(`zone:${booking.id}`);
    setActionError(null);
    try {
      await updateSlotBooking(booking.id, { clientId, currentZone });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut actualiza zona.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelBooking = async (booking: SlotBooking) => {
    if (busyKey) return;
    setBusyKey(`cancel-bk:${booking.id}`);
    setActionError(null);
    setActionNotice(null);
    try {
      await cancelSlotBooking(booking.id, { role: 'client', clientId });
      setActionNotice(`Rezervarea #${booking.passCode} a fost anulată.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut anula rezervarea.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelRoute = async (route: ActiveRoute) => {
    if (busyKey) return;
    setBusyKey(`cancel-rt:${route.passCode}`);
    setActionError(null);
    setActionNotice(null);
    try {
      await cancelActiveRoute(route.passCode, clientId);
      setActionNotice(`Ruta #${route.passCode} a fost anulată.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut anula ruta.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelStandby = async (req: SlotStandbyRequest) => {
    if (busyKey) return;
    setBusyKey(`cancel-stb:${req.id}`);
    setActionError(null);
    try {
      await cancelSlotStandby(req.id, clientId);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut anula cererea standby.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const hasAlerts =
    visibleOffers.length > 0 ||
    rerouteSuggestions.length > 0 ||
    Boolean(actionNotice) ||
    Boolean(actionError);

  return (
    <>
      {/* Targeted Live Alerts (strictly scoped to this phone's clientId) */}
      {hasAlerts ? (
        <section
          aria-label="Alerte live SetRoute"
          className="mb-4 space-y-3"
        >
          <AnimatePresence>
            {actionNotice ? (
              <motion.div
                key="action-notice"
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="road-sign sign-blue flex items-start justify-between gap-2 px-3.5 py-2.5 text-[13px] font-bold"
              >
                <span>{actionNotice}</span>
                <button
                  type="button"
                  aria-label="Închide notificarea"
                  onClick={() => setActionNotice(null)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper/20 text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
              </motion.div>
            ) : null}

            {actionError ? (
              <motion.div
                key="action-error"
                role="alert"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="road-sign sign-stop flex items-start justify-between gap-2 px-3.5 py-2.5 text-[13px] font-bold"
              >
                <span className="flex items-start gap-2">
                  <IconStop size={16} className="mt-0.5 shrink-0" />
                  {actionError}
                </span>
                <button
                  type="button"
                  aria-label="Închide eroarea"
                  onClick={() => setActionError(null)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink/15 text-ink cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
              </motion.div>
            ) : null}

            {/* Smart Reroute Banners (Continuous Routes) */}
            {rerouteSuggestions.map((s) => (
              <motion.article
                key={`reroute-${s.routePassCode}-${s.oldVenue.id}-${s.newVenue.id}`}
                id={`smart-reroute-banner-${s.routePassCode}`}
                data-testid="smart-reroute-banner"
                role="status"
                aria-live="polite"
                {...motionKit.slapIn}
                exit={{ opacity: 0, y: -8 }}
                transition={motionKit.slap}
                className="sticker space-y-3 bg-signal p-4 text-ink"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-ink px-2 py-1 text-[11px] font-extrabold tracking-[0.08em] text-signal uppercase">
                    <IconRefresh size={14} />
                    Rerutare inteligentă · #{s.routePassCode}
                  </span>
                  <span className="font-mono text-[12px] font-bold text-[#9c2a07] tabular-nums">
                    +{s.delayMinutes}m întârziere
                  </span>
                </div>
                <p className="text-[14px] leading-snug font-bold">
                  Coada la <strong>{s.oldVenue.name}</strong> a crescut și ai rata ținta
                  la <strong>{s.nextStage}</strong>. <strong>{s.newVenue.name}</strong>{' '}
                  este mai rapid cu <strong>{s.minutesSaved} min</strong>
                  {s.newReserveMinutes >= 0
                    ? ` (+${s.newReserveMinutes} min rezervă).`
                    : '.'}
                </p>
                <button
                  type="button"
                  id={`accept-reroute-btn-${s.routePassCode}`}
                  disabled={busyKey === `reroute:${s.routePassCode}`}
                  onClick={() =>
                    void handleReroute(
                      s.routePassCode,
                      s.oldVenue.id,
                      s.newVenue.id,
                      s.newVenue.name,
                    )
                  }
                  className="road-sign sign-green inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  <IconArrowRoute size={18} />
                  <span>
                    {busyKey === `reroute:${s.routePassCode}`
                      ? 'Se rerutează...'
                      : `Rerutează acum spre ${s.newVenue.name}`}
                  </span>
                </button>
              </motion.article>
            ))}

            {/* Smart Swap / Direct Standby Offer Cards */}
            {visibleOffers.map((offer) => {
              const isFlex =
                offer.kind === 'ONE_HOP_SWAP' && offer.flexClientId === clientId;
              const isStandby = offer.standbyClientId === clientId;
              const iAccepted = isFlex ? offer.flexAccepted : offer.standbyAccepted;

              if (offer.status === 'PENDING') {
                return (
                  <motion.article
                    key={offer.id}
                    id={`swap-offer-card-${offer.id}`}
                    data-testid="swap-offer-card"
                    data-offer-kind={offer.kind}
                    data-offer-role={isFlex ? 'flex' : 'standby'}
                    role="status"
                    aria-live="polite"
                    {...motionKit.slapIn}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={motionKit.slap}
                    className="sticker space-y-3 bg-paper p-4 text-ink ring-[3px] ring-ultramarine"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-ultramarine px-2.5 py-1 text-[11px] font-extrabold tracking-[0.08em] text-white uppercase">
                        <IconSwap size={14} />
                        {offer.kind === 'ONE_HOP_SWAP'
                          ? 'Ofertă Smart Swap'
                          : 'Loc liber din Standby'}
                      </span>
                      {isFlex && offer.flexOldPassCode ? (
                        <span className="stamp text-[11px]">
                          <IconLock size={12} />
                          #{offer.flexOldPassCode} protejat
                        </span>
                      ) : null}
                    </div>

                    {isFlex ? (
                      <>
                        <h3 className="font-display text-[22px] leading-tight text-ink">
                          S-a eliberat slotul {offer.openSlotStartHHMM} la {offer.venueName}
                        </h3>
                        <p className="text-[14px] leading-relaxed font-semibold text-ink/85">
                          Vrei să intri mai devreme ({offer.openSlotStartHHMM} –{' '}
                          {offer.openSlotEndHHMM})? Biletul tău actual{' '}
                          <strong className="font-mono text-ultramarine">
                            #{offer.flexOldPassCode}
                          </strong>{' '}
                          la <strong>{offer.laterSlotStartHHMM}</strong> rămâne 100%
                          protejat până confirmă ambele grupuri.
                        </p>
                      </>
                    ) : (
                      <>
                        <h3 className="font-display text-[22px] leading-tight text-ink">
                          {offer.kind === 'ONE_HOP_SWAP'
                            ? `Se eliberează ${offer.laterSlotStartHHMM} la ${offer.venueName}`
                            : `Loc liber la ${offer.openSlotStartHHMM} · ${offer.venueName}`}
                        </h3>
                        <p className="text-[14px] leading-relaxed font-semibold text-ink/85">
                          {offer.kind === 'ONE_HOP_SWAP'
                            ? `Se eliberează ${offer.laterSlotStartHHMM} – ${offer.laterSlotEndHHMM} printr-o rocadă între grupuri.`
                            : `S-a eliberat direct slotul ${offer.openSlotStartHHMM} – ${offer.openSlotEndHHMM}.`}{' '}
                          {offer.standbyNextStage && offer.standbyReserveMinutes !== null
                            ? `Ajungi la ${offer.standbyNextStage} cu +${offer.standbyReserveMinutes} min rezervă.`
                            : ''}{' '}
                          Confirmi?
                        </p>
                      </>
                    )}

                    {iAccepted ? (
                      <div
                        data-testid="offer-waiting-other-group"
                        className="flex items-center gap-2 rounded-[10px] bg-arrow-soft px-3 py-2.5 text-[14px] font-extrabold text-ink"
                      >
                        <LiveBeacon live className="bg-arrow-deep" />
                        <span>Ai acceptat — așteptăm confirmarea celuilalt grup...</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          id={`offer-accept-btn-${offer.id}`}
                          data-testid="offer-accept-btn"
                          disabled={busyKey === `offer:${offer.id}`}
                          onClick={() => void handleRespondOffer(offer, true)}
                          className="road-sign sign-green inline-flex min-h-[48px] items-center justify-center gap-1.5 px-3 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                        >
                          <IconCheck size={17} />
                          <span>{isFlex ? 'Acceptă mutarea' : 'Acceptă locul'}</span>
                        </button>
                        <button
                          type="button"
                          id={`offer-decline-btn-${offer.id}`}
                          data-testid="offer-decline-btn"
                          disabled={busyKey === `offer:${offer.id}`}
                          onClick={() => void handleRespondOffer(offer, false)}
                          className="road-sign sign-asphalt inline-flex min-h-[48px] items-center justify-center px-3 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                        >
                          {isFlex ? 'Păstrează slotul actual' : 'Refuză'}
                        </button>
                      </div>
                    )}
                  </motion.article>
                );
              }

              if (offer.status === 'COMMITTED') {
                const newCode = isFlex
                  ? offer.committedFlexPassCode
                  : isStandby
                    ? offer.committedStandbyPassCode
                    : null;
                const newTime = isFlex
                  ? `${offer.openSlotStartHHMM} – ${offer.openSlotEndHHMM}`
                  : offer.kind === 'ONE_HOP_SWAP'
                    ? `${offer.laterSlotStartHHMM} – ${offer.laterSlotEndHHMM}`
                    : `${offer.openSlotStartHHMM} – ${offer.openSlotEndHHMM}`;
                return (
                  <motion.article
                    key={offer.id}
                    data-testid="swap-committed-banner"
                    role="status"
                    aria-live="polite"
                    {...motionKit.slapIn}
                    exit={{ opacity: 0 }}
                    transition={motionKit.slap}
                    className="sticker space-y-3 bg-arrow p-4 text-ink"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-ink px-2 py-1 font-mono text-[11px] font-bold text-arrow uppercase">
                          <IconCheck size={13} />
                          Pass nou emis · #{newCode}
                        </span>
                        <h3 className="mt-1.5 font-display text-[22px] leading-tight text-ink">
                          Confirmat la {offer.venueName} ({newTime})
                        </h3>
                      </div>
                      <button
                        type="button"
                        aria-label="Închide confirmarea"
                        onClick={() => dismissOffer(offer.id)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper cursor-pointer"
                      >
                        <X className="h-4 w-4" strokeWidth={3} />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={onOpenDrawer}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-ink px-3 text-[13px] font-extrabold text-arrow cursor-pointer"
                      >
                        <IconTicket size={16} />
                        Deschide biletul #{newCode}
                      </button>
                      <button
                        type="button"
                        onClick={() => onFocusVenueOnMap(offer.venueId)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] bg-paper px-3 text-[13px] font-extrabold text-ink ring-[2px] ring-ink cursor-pointer"
                      >
                        <IconPin size={15} />
                        Harta 3D
                      </button>
                    </div>
                  </motion.article>
                );
              }

              // DECLINED or WITHDRAWN
              return (
                <motion.article
                  key={offer.id}
                  data-testid="swap-status-banner"
                  role="status"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="sticker flex items-start justify-between gap-3 bg-paper p-3.5 text-ink"
                >
                  <div className="min-w-0">
                    <p className="text-[12px] font-extrabold tracking-[0.06em] text-ultramarine uppercase">
                      {offer.venueName} ·{' '}
                      {offer.status === 'DECLINED' ? 'Ofertă refuzată' : 'Ofertă retrasă'}
                    </p>
                    <p className="mt-1 text-[13px] leading-snug font-semibold text-ink/85">
                      {offer.reasonRo ?? 'Rezervarea inițială rămâne 100% protejată.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Închide mesajul"
                    onClick={() => dismissOffer(offer.id)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink/10 text-ink cursor-pointer"
                  >
                    <X className="h-4 w-4" strokeWidth={2.8} />
                  </button>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </section>
      ) : null}

      {/* Persistent "Biletele & Rutele Mele" Sticker Drawer */}
      <AnimatePresence>
        {drawerOpen ? (
          <motion.div
            key="passes-drawer"
            className="fixed inset-0 z-[65] flex items-end justify-center overflow-hidden overscroll-contain"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <button
              type="button"
              aria-label="Închide biletele mele"
              className="absolute inset-0 touch-none bg-black/70 cursor-default"
              onClick={onCloseDrawer}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="my-passes-drawer-title"
              id="my-passes-drawer"
              className="relative max-h-[88dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[24px] bg-paper p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink shadow-[0_-3px_0_0_var(--color-paper),0_-14px_32px_rgb(0_0_0/0.65)] md:mb-6 md:rounded-[18px] md:shadow-[0_0_0_3px_var(--color-paper),0_14px_30px_rgb(0_0_0/0.65)]"
              initial={motionKit.reduced ? { opacity: 0 } : { y: '100%' }}
              animate={motionKit.reduced ? { opacity: 1 } : { y: 0 }}
              exit={motionKit.reduced ? { opacity: 0 } : { y: '100%' }}
              transition={motionKit.glide}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] font-bold tracking-[0.08em] text-ultramarine uppercase">
                    Sesiune izolată · {clientId.slice(0, 10)}
                  </p>
                  <h2
                    id="my-passes-drawer-title"
                    className="mt-1 font-display text-[28px] leading-none text-ink"
                  >
                    Biletele &amp; Rutele Mele
                  </h2>
                </div>
                <button
                  type="button"
                  id="close-my-passes-btn"
                  onClick={onCloseDrawer}
                  aria-label="Închide"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-paper cursor-pointer active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={3} />
                </button>
              </div>

              {activeSlotBookings.length === 0 &&
              activeRoutes.length === 0 &&
              activeStandby.length === 0 ? (
                <div className="mt-5 rounded-[14px] bg-paper-dim p-5 text-center">
                  <p className="text-[16px] font-extrabold">
                    Nu ai încă bilete sau rute active
                  </p>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-ink/70">
                    Deschide Harta 3D, alege o locație cu coadă live sau rezervă un
                    slot disponibil și codul tău unic va apărea instant aici.
                  </p>
                </div>
              ) : (
                <div className="mt-5 space-y-5">
                  {/* Slotted Booking Passes */}
                  {activeSlotBookings.length > 0 ? (
                    <div className="space-y-3">
                      <h3 className="flex items-center gap-1.5 text-[12px] font-extrabold tracking-[0.08em] text-ink/70 uppercase">
                        <IconCalendar size={15} />
                        Rezervări pe Slot ({activeSlotBookings.length})
                      </h3>

                      {activeSlotBookings.map((bk) => {
                        const isLocked = lockedSwapSet.has(bk.slotId);
                        return (
                          <article
                            key={bk.id}
                            data-testid={`my-slot-pass-${bk.passCode}`}
                            className="space-y-3 rounded-[16px] bg-ink p-4 text-paper"
                          >
                            <div className="flex items-start gap-3.5">
                              <div className="shrink-0 rounded-[10px] bg-white p-2">
                                <QRCodeSVG
                                  value={bk.passCode}
                                  size={82}
                                  bgColor="#FFFFFF"
                                  fgColor="#121212"
                                  level="M"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-[6px] bg-arrow px-2 py-0.5 font-mono text-[13px] font-bold text-ink">
                                    #{bk.passCode}
                                  </span>
                                  {bk.status === 'CHECKED_IN' ? (
                                    <span className="rounded-[6px] bg-mint px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                                      Validat ({bk.verifiedCount}/{bk.groupSize})
                                    </span>
                                  ) : isLocked ? (
                                    <span className="inline-flex items-center gap-1 rounded-[6px] bg-signal px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                                      <IconLock size={11} />
                                      Protejat în Swap
                                    </span>
                                  ) : (
                                    <span className="rounded-[6px] bg-paper/15 px-2 py-0.5 font-mono text-[11px] font-bold text-paper uppercase">
                                      Activ
                                    </span>
                                  )}
                                </div>
                                <h4 className="mt-1.5 text-[16px] leading-tight font-extrabold">
                                  {bk.venueName}
                                </h4>
                                <p className="mt-0.5 font-mono text-[13px] font-bold text-pink tabular-nums">
                                  {bk.startHHMM} – {bk.endHHMM} · {bk.groupSize} pers.
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-ink-2 tabular-nums">
                                  Check-in cutoff: {bk.cutoffHHMM}
                                  {bk.nextStage ? ` · apoi ${bk.nextStage}` : ''}
                                </p>
                              </div>
                            </div>

                            {bk.status === 'ACTIVE' ? (
                              <div className="space-y-2.5 border-t border-white/15 pt-3">
                                <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-[10px] bg-white/10 px-3 py-2">
                                  <span className="text-[13px] font-bold text-paper">
                                    Deschis să intru mai devreme
                                  </span>
                                  <input
                                    type="checkbox"
                                    id={`toggle-flex-${bk.id}`}
                                    data-testid={`toggle-flex-${bk.passCode}`}
                                    checked={bk.openToEarlier}
                                    disabled={busyKey === `flex:${bk.id}`}
                                    onChange={(e) =>
                                      void handleToggleFlexible(bk, e.target.checked)
                                    }
                                    className="h-5 w-5 shrink-0 cursor-pointer accent-[#2DBE4E]"
                                  />
                                </label>

                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`zone-select-${bk.id}`}
                                    className="text-[12px] font-bold text-ink-2"
                                  >
                                    Zona ta actuală
                                  </label>
                                  <select
                                    id={`zone-select-${bk.id}`}
                                    value={bk.currentZone}
                                    disabled={busyKey === `zone:${bk.id}`}
                                    onChange={(e) =>
                                      void handleChangeZone(
                                        bk,
                                        e.target.value as FestivalZoneId,
                                      )
                                    }
                                    className="min-h-[40px] rounded-[8px] bg-paper px-2.5 text-[13px] font-bold text-ink"
                                  >
                                    {FESTIVAL_ZONE_OPTIONS.map((z) => (
                                      <option key={z.id} value={z.id}>
                                        {z.shortLabel}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onCloseDrawer();
                                      onFocusVenueOnMap(bk.venueId);
                                    }}
                                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-arrow px-3 text-[13px] font-extrabold text-ink cursor-pointer"
                                  >
                                    <IconPin size={14} />
                                    Harta 3D
                                  </button>
                                  <button
                                    type="button"
                                    id={`cancel-slot-booking-${bk.id}`}
                                    disabled={busyKey === `cancel-bk:${bk.id}`}
                                    onClick={() => void handleCancelBooking(bk)}
                                    className="inline-flex min-h-[42px] items-center justify-center rounded-[10px] border-2 border-ink bg-pink-deep px-3 text-[13px] font-extrabold text-paper cursor-pointer disabled:opacity-50"
                                  >
                                    Anulează rezervarea
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Active Continuous Multi-Stop Routes */}
                  {activeRoutes.length > 0 ? (
                    <div className="space-y-3">
                      <h3 className="flex items-center gap-1.5 text-[12px] font-extrabold tracking-[0.08em] text-ink/70 uppercase">
                        <IconArrowRoute size={15} />
                        Rute Active ({activeRoutes.length})
                      </h3>

                      {activeRoutes.map((rt) => (
                        <article
                          key={rt.id}
                          data-testid={`my-route-pass-${rt.passCode}`}
                          className="space-y-3 rounded-[16px] bg-ink p-4 text-paper"
                        >
                          <div className="flex items-start gap-3.5">
                            <div className="shrink-0 rounded-[10px] bg-white p-2">
                              <QRCodeSVG
                                value={rt.passCode}
                                size={82}
                                bgColor="#FFFFFF"
                                fgColor="#121212"
                                level="M"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="inline-block rounded-[6px] bg-pink px-2 py-0.5 font-mono text-[13px] font-bold text-ink">
                                #{rt.passCode}
                              </span>
                              <p className="mt-1.5 text-[15px] font-extrabold">
                                Rută {rt.stops.length}{' '}
                                {rt.stops.length === 1 ? 'oprire' : 'opriri'} ·{' '}
                                {rt.groupSize} pers.
                              </p>
                              {rt.nextStage ? (
                                <p className="mt-0.5 flex items-center gap-1 font-mono text-[12px] text-arrow">
                                  <IconStage size={13} />
                                  Țintă: {rt.nextStage}
                                  {rt.targetArrivalHHMM ? ` (${rt.targetArrivalHHMM})` : ''}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <ul className="space-y-1.5">
                            {rt.stops.map((st, idx) => (
                              <li
                                key={st.venueId}
                                className="flex items-center justify-between gap-2 rounded-[8px] bg-white/10 px-2.5 py-1.5 text-[13px] font-bold"
                              >
                                <span className="truncate">
                                  {idx + 1}. {st.venueName}
                                </span>
                                <span
                                  className={cn(
                                    'shrink-0 rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase',
                                    st.status === 'CHECKED_IN'
                                      ? 'bg-arrow text-ink'
                                      : 'bg-signal text-ink',
                                  )}
                                >
                                  {st.status === 'CHECKED_IN'
                                    ? `Validat (${st.verifiedCount}/${rt.groupSize})`
                                    : 'Pe drum'}
                                </span>
                              </li>
                            ))}
                          </ul>

                          <button
                            type="button"
                            id={`drawer-cancel-route-${rt.passCode}`}
                            disabled={busyKey === `cancel-rt:${rt.passCode}`}
                            onClick={() => void handleCancelRoute(rt)}
                            className="inline-flex min-h-[42px] w-full items-center justify-center rounded-[10px] border-2 border-ink bg-pink-deep px-3 text-[13px] font-extrabold text-paper cursor-pointer disabled:opacity-50"
                          >
                            Anulează ruta
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : null}

                  {/* Active Standby Requests */}
                  {activeStandby.length > 0 ? (
                    <div className="space-y-3">
                      <h3 className="flex items-center gap-1.5 text-[12px] font-extrabold tracking-[0.08em] text-ink/70 uppercase">
                        <IconBell size={15} />
                        Standby Activ ({activeStandby.length})
                      </h3>

                      {activeStandby.map((req) => (
                        <article
                          key={req.id}
                          data-testid={`my-standby-${req.id}`}
                          className="space-y-2.5 rounded-[14px] bg-paper-dim p-3.5 text-ink"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-[15px] font-extrabold">
                                {req.venueName}
                              </h4>
                              <p className="mt-0.5 font-mono text-[12px] font-semibold text-ink/75 tabular-nums">
                                {req.groupSize} pers. · după{' '}
                                {formatFestivalMinutes(req.availableFromMinutes)} din{' '}
                                {getZoneAnchor(req.originZone).shortLabel}
                                {req.nextStage ? ` → ${req.nextStage}` : ''}
                              </p>
                            </div>
                            <span className="stamp text-[10px]">
                              {req.status === 'OFFERED' ? 'Ofertă activă' : 'În așteptare'}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busyKey === `cancel-stb:${req.id}`}
                            onClick={() => void handleCancelStandby(req)}
                            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-[10px] bg-ink px-3 text-[13px] font-extrabold text-paper cursor-pointer disabled:opacity-50"
                          >
                            Retrage-te din Standby
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}

              <button
                type="button"
                onClick={onCloseDrawer}
                className="road-sign sign-green mt-6 inline-flex min-h-[50px] w-full items-center justify-center gap-2 text-[15px] font-extrabold cursor-pointer"
              >
                Înapoi la festival
                <ArrowRight className="h-5 w-5" strokeWidth={3} />
              </button>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

/** Compact floating pill button for header/top bar to open "Biletele & Rutele Mele". */
export function MyPassesButton({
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
      id="open-my-passes-btn"
      data-testid="open-my-passes-btn"
      onClick={onClick}
      className={cn(
        'road-sign inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3 text-[12px] font-extrabold whitespace-nowrap transition-transform active:scale-95 cursor-pointer sm:text-[13px]',
        hasPendingOffer
          ? 'sign-pink-soft'
          : totalCount > 0
            ? 'sign-pink'
            : 'sign-paper',
      )}
    >
      <IconTicket size={16} />
      <span>Bilete</span>
      {totalCount > 0 || hasPendingOffer ? (
        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-ink px-1.5 font-mono text-[11px] font-bold text-paper tabular-nums">
          <FlipNumber value={totalCount + (hasPendingOffer ? 1 : 0)} />
        </span>
      ) : null}
    </button>
  );
}
