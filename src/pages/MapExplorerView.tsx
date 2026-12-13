import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowRight, Plus, QrCode, Search, X } from 'lucide-react';
import type { ArtistSet } from '@/data/mockLineup';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  ENTRY_QR_ANCHOR,
  getZoneAnchor,
  STAGE_ANCHORS,
  type LiveVenue,
  type MapAnchorPoint,
  type VenueCategory,
  type VenueCategoryFilter,
} from '@/data/mockVenues';
import {
  cancelActiveRoute,
  createActiveRoute,
  useLiveVenues,
} from '@/hooks/useLiveVenues';
import {
  evaluateChainedRoute,
  rankCandidateVenues,
  type ActiveWindowContext,
} from '@/utils/routeCalculator';
import { FestivalMap3DView } from '@/components/map/FestivalMap3DView';
import { VenueRankingCard } from '@/components/VenueRankingCard';
import { SlottedVenueCard } from '@/components/SlottedVenueCard';
import { BubbleText, FlipNumber } from '@/components/brand/Brand';
import { MaskingTape, PaperBurst } from '@/components/brand/PaperEffects';
import {
  CATEGORY_ICON,
  IconAll,
  IconPin,
  IconStage,
  IconStop,
  IconUsers,
  IconUTurn,
  IconWave,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { CATEGORY_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

export interface MapExplorerViewProps {
  clientId: string;
  windowContext: ActiveWindowContext | null;
  selectedArtists: readonly ArtistSet[];
  groupSize: number;
  concertBufferMinutes: number;
  initialFocusVenueId?: string | null;
  onOpenMyPasses: () => void;
  onBack: () => void;
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function MapExplorerView({
  clientId,
  windowContext,
  selectedArtists,
  groupSize,
  concertBufferMinutes,
  initialFocusVenueId = null,
  onOpenMyPasses,
  onBack,
}: MapExplorerViewProps) {
  const motionKit = useBrandMotion();
  const {
    venues,
    festivalClockMinutes,
    occupiedSlotIds,
    lockedSwapSlotIds,
    myRoutes,
    mySlotBookings,
    myStandbyRequests,
    connected,
  } = useLiveVenues({ role: 'client', clientId });

  const [selectedCategory, setSelectedCategory] =
    useState<VenueCategoryFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pickingAnotherStop, setPickingAnotherStop] = useState(false);

  // Strictly default to Intrarea Principală (QR Scan), with optional toggle to previous concert stage
  const [usePreviousStageStart, setUsePreviousStageStart] = useState(false);

  // Draft multi-stop chained route IDs (before confirmation)
  const [draftStopIds, setDraftStopIds] = useState<string[]>([]);
  const [previewVenueId, setPreviewVenueId] = useState<string | null>(null);

  const [submittingRoute, setSubmittingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [qrExpanded, setQrExpanded] = useState(true);
  const [routeBurstCount, setRouteBurstCount] = useState(0);

  const occupiedSlotSet = useMemo(() => new Set(occupiedSlotIds), [occupiedSlotIds]);
  const lockedSwapSlotSet = useMemo(() => new Set(lockedSwapSlotIds), [lockedSwapSlotIds]);

  // Bind confirmed continuous route directly to server-authoritative active route for this clientId
  const activeConfirmedRoute = useMemo(() => {
    const active = myRoutes.filter((r) => r.status === 'ACTIVE');
    if (active.length === 0) return null;
    if (windowContext) {
      return (
        active.find((r) => r.windowId === windowContext.id) ??
        active[active.length - 1]
      );
    }
    return active[active.length - 1];
  }, [myRoutes, windowContext]);

  // Focus a specific venue when navigated from "Harta 3D" button on a pass or committed swap
  useEffect(() => {
    if (!initialFocusVenueId) return;
    const target = venues.find((v) => v.id === initialFocusVenueId);
    if (!target) return;
    setSelectedCategory(target.category);
    setPickingAnotherStop(false);
    setPreviewVenueId(target.id);
  }, [initialFocusVenueId, venues]);

  const initialOrigin: MapAnchorPoint = useMemo(() => {
    if (activeConfirmedRoute) {
      return getZoneAnchor(activeConfirmedRoute.originId);
    }
    if (usePreviousStageStart && windowContext) {
      return STAGE_ANCHORS[windowContext.fromStage];
    }
    return ENTRY_QR_ANCHOR;
  }, [activeConfirmedRoute, usePreviousStageStart, windowContext]);

  const effectiveStopIds = useMemo(
    () =>
      activeConfirmedRoute
        ? activeConfirmedRoute.stops.map((s) => s.venueId)
        : draftStopIds,
    [activeConfirmedRoute, draftStopIds],
  );

  // Resolve live venue objects for chained stops so SSE updates & Smart Reroutes recalculate live
  // (excluding our own +groupSize on EN_ROUTE stops once confirmed so we don't wait behind ourselves)
  const chainedStops: LiveVenue[] = useMemo(() => {
    const byId = new Map(venues.map((v) => [v.id, v]));
    const enRouteConfirmedSet = new Set(
      activeConfirmedRoute
        ? activeConfirmedRoute.stops
            .filter((s) => s.status === 'EN_ROUTE')
            .map((s) => s.venueId)
        : [],
    );
    const activeGroup = activeConfirmedRoute?.groupSize ?? groupSize;

    return effectiveStopIds
      .map((id) => byId.get(id))
      .filter((v): v is LiveVenue => Boolean(v))
      .map((v) =>
        enRouteConfirmedSet.has(v.id)
          ? { ...v, virtualQueue: Math.max(0, v.virtualQueue - activeGroup) }
          : v,
      );
  }, [venues, effectiveStopIds, activeConfirmedRoute, groupSize]);

  const effectiveGroupSize = activeConfirmedRoute?.groupSize ?? groupSize;

  const chainSummary = useMemo(
    () =>
      evaluateChainedRoute({
        initialOrigin,
        stops: chainedStops,
        groupSize: effectiveGroupSize,
        windowContext,
      }),
    [initialOrigin, chainedStops, effectiveGroupSize, windowContext],
  );

  const excludeVenueIds = useMemo(() => new Set(effectiveStopIds), [effectiveStopIds]);

  const hasActiveIntent = selectedCategory !== null || searchQuery.trim().length > 0;
  const effectiveCategory: VenueCategoryFilter = selectedCategory ?? 'all';

  // Continuous (queue/batch) venues ranked by fastest arrival at next concert
  const continuousVenues = useMemo(
    () => venues.filter((v) => v.serviceMode !== 'TIME_SLOTS'),
    [venues],
  );

  const rankedResult = useMemo(
    () =>
      rankCandidateVenues({
        venues: continuousVenues,
        currentOriginCoords: chainSummary.currentOriginCoords,
        groupSize,
        category: effectiveCategory,
        searchQuery,
        excludeVenueIds,
        remainingBudgetMinutes: chainSummary.remainingBudgetForNextStop,
        nextConcertStage: windowContext?.toStage ?? null,
      }),
    [
      continuousVenues,
      chainSummary.currentOriginCoords,
      chainSummary.remainingBudgetForNextStop,
      groupSize,
      effectiveCategory,
      searchQuery,
      excludeVenueIds,
      windowContext?.toStage,
    ],
  );

  // Live TIME_SLOTS venues matching active category/search
  const matchingSlottedVenues = useMemo(() => {
    const query = normalizeSearch(searchQuery);
    return venues.filter((v) => {
      if (v.serviceMode !== 'TIME_SLOTS') return false;
      if (effectiveCategory !== 'all' && v.category !== effectiveCategory) return false;
      if (!query) return true;
      const meta = CATEGORY_META[v.category];
      const hay = normalizeSearch(
        `${v.name} ${v.tagline} ${meta.labelRo} ${meta.shortLabel} ${v.category} slot rezervare`,
      );
      return hay.includes(query);
    });
  }, [venues, effectiveCategory, searchQuery]);

  const liveSlottedVenues = useMemo(
    () => matchingSlottedVenues.filter((v) => v.isLive),
    [matchingSlottedVenues],
  );
  const offlineSlottedCount = matchingSlottedVenues.length - liveSlottedVenues.length;
  const totalOfflineCount = rankedResult.offlineCount + offlineSlottedCount;

  const allContinuousCandidates = useMemo(
    () => [...rankedResult.feasible, ...rankedResult.infeasible],
    [rankedResult.feasible, rankedResult.infeasible],
  );

  const totalLiveMatchingCount =
    allContinuousCandidates.length + liveSlottedVenues.length;

  // Auto-select top candidate for map preview when intent is active
  useEffect(() => {
    if (!hasActiveIntent) {
      setPreviewVenueId(null);
      return;
    }
    const validIds = new Set([
      ...allContinuousCandidates.map((c) => c.venue.id),
      ...liveSlottedVenues.map((v) => v.id),
    ]);
    if (!previewVenueId || !validIds.has(previewVenueId)) {
      setPreviewVenueId(
        allContinuousCandidates[0]?.venue.id ?? liveSlottedVenues[0]?.id ?? null,
      );
    }
  }, [hasActiveIntent, allContinuousCandidates, liveSlottedVenues, previewVenueId]);

  const liveCountsByCategory = useMemo(() => {
    const counts: Record<VenueCategory, number> = {
      food: 0,
      entertainment: 0,
      toilet: 0,
      drinks: 0,
      merch: 0,
    };
    for (const v of venues) {
      if (v.isLive && !excludeVenueIds.has(v.id)) {
        counts[v.category] += 1;
      }
    }
    return counts;
  }, [venues, excludeVenueIds]);

  const handleChooseCategory = (cat: VenueCategoryFilter) => {
    setSelectedCategory(cat);
    setPickingAnotherStop(false);
  };

  const handleSelectFromMap = (venueId: string) => {
    const target = venues.find((v) => v.id === venueId);
    if (!target || !target.isLive) return;
    if (effectiveStopIds.includes(venueId)) return;

    if (
      selectedCategory === null ||
      (selectedCategory !== 'all' && selectedCategory !== target.category)
    ) {
      setSelectedCategory(target.category);
    }
    setPickingAnotherStop(false);
    setPreviewVenueId(venueId);

    window.setTimeout(() => {
      const cardEl = document.getElementById(`venue-card-${venueId}`);
      cardEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleAddStop = (venueId: string) => {
    if (activeConfirmedRoute) return;
    setDraftStopIds((prev) => (prev.includes(venueId) ? prev : [...prev, venueId]));
    setPreviewVenueId(null);
    setSearchQuery('');
    setSelectedCategory(null);
    setPickingAnotherStop(false);
    setRouteError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRemoveStop = (venueId: string) => {
    if (activeConfirmedRoute) return;
    setDraftStopIds((prev) => prev.filter((id) => id !== venueId));
  };

  const handleStartAnotherStop = () => {
    setPickingAnotherStop(true);
    setSelectedCategory(null);
    setSearchQuery('');
  };

  const handleConfirmRoute = async () => {
    if (chainedStops.length === 0 || submittingRoute || activeConfirmedRoute) return;
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      await createActiveRoute({
        clientId,
        groupSize,
        stopVenueIds: chainedStops.map((s) => s.id),
        originId: initialOrigin.id,
        nextStage: windowContext?.toStage ?? null,
        usableBudgetMinutes: windowContext?.usableBudgetMinutes ?? null,
        windowId: windowContext?.id ?? null,
        windowStartHHMM: windowContext?.startHHMM ?? null,
        targetArrivalHHMM: windowContext?.targetArrivalHHMM ?? null,
      });
      setDraftStopIds([]);
      setQrExpanded(true);
      setRouteBurstCount((c) => c + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setRouteError(
        err instanceof Error ? err.message : 'Nu am putut înregistra coada virtuală.',
      );
    } finally {
      setSubmittingRoute(false);
    }
  };

  const handleCancelConfirmedRoute = async () => {
    if (!activeConfirmedRoute || submittingRoute) return;
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      await cancelActiveRoute(activeConfirmedRoute.passCode, clientId);
      setDraftStopIds([]);
    } catch (err) {
      setRouteError(
        err instanceof Error ? err.message : 'Nu am putut elibera coada virtuală.',
      );
    } finally {
      setSubmittingRoute(false);
    }
  };

  const showCategoryIntentPicker =
    !activeConfirmedRoute &&
    (!hasActiveIntent || pickingAnotherStop) &&
    (chainedStops.length === 0 || pickingAnotherStop);

  const showRankings =
    !activeConfirmedRoute && hasActiveIntent && !pickingAnotherStop;

  const totalLive = venues.filter((v) => v.isLive && !excludeVenueIds.has(v.id)).length;

  // Include previewed slotted venue as a lightweight map candidate so 3D route ribbon draws to it!
  const mapCandidates = useMemo(() => {
    if (!showRankings) return [];
    const base = [...allContinuousCandidates];
    for (const sv of liveSlottedVenues) {
      if (base.some((c) => c.venue.id === sv.id)) continue;
      base.push({
        venue: sv,
        rank: base.length + 1,
        walkToVenueMinutes: 0,
        timing: {
          totalQueuePeople: 0,
          queueWaitMinutes: 0,
          groupServiceMinutes: sv.slotDurationMinutes,
          dwellMinutes: 0,
          venueStayMinutes: sv.slotDurationMinutes,
          waitBeforeServiceMinutes: 0,
        },
        walkToConcertMinutes: 0,
        legAndOnwardTotal: sv.slotDurationMinutes,
        legFinishMinutes: sv.slotDurationMinutes,
        fitsInBudget: true,
        reserveLeftMinutes: null,
      });
    }
    return base;
  }, [showRankings, allContinuousCandidates, liveSlottedVenues]);

  return (
    <motion.div
      key="map-explorer"
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="pb-16"
    >
      {/* 1. Context bar */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            id="back-to-schedule-btn"
            onClick={onBack}
            className="road-sign sign-paper inline-flex min-h-[44px] items-center gap-2 px-3 text-[13px] font-extrabold whitespace-nowrap cursor-pointer active:scale-95"
          >
            <IconUTurn size={18} />
            <span>Înapoi la program</span>
          </button>

          <span
            data-testid="live-sse-pill"
            role="status"
            className={cn(
              'stamp text-[12px]',
              connected ? 'stamp-green' : 'bg-pink-soft text-ink border-ink',
            )}
          >
            <LiveBeacon live={connected} className={connected ? 'bg-ink' : 'bg-pink-deep'} />
            <span>{connected ? 'LIVE' : 'SYNC'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {windowContext ? (
            <span className="road-sign sign-pink-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 font-mono text-[13px] font-bold whitespace-nowrap tabular-nums">
              Buget <FlipNumber value={windowContext.usableBudgetMinutes} />m →{' '}
              {windowContext.toStage} ({windowContext.targetArrivalHHMM})
            </span>
          ) : (
            <span className="road-sign sign-paper inline-flex min-h-[38px] items-center gap-2 px-3 text-[13px] font-bold">
              <IconPin size={15} className="text-ultramarine" />
              Explorare liberă (buffer {concertBufferMinutes}m)
            </span>
          )}

          {windowContext && !activeConfirmedRoute ? (
            <button
              type="button"
              id="toggle-start-anchor-btn"
              onClick={() => setUsePreviousStageStart((prev) => !prev)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 text-[13px] font-bold whitespace-nowrap text-ink shadow-[0_2px_6px_rgb(20_20_20/0.12)] hover:bg-pink-soft cursor-pointer"
            >
              <IconPin size={15} className="text-pink-deep" />
              <span>
                Plecare: {initialOrigin.shortLabel}
                <span className="ml-1.5 text-ink-2">· schimbă</span>
              </span>
            </button>
          ) : (
            <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 text-[13px] font-bold text-ink">
              <IconUsers size={14} className="text-ultramarine" /> {effectiveGroupSize} ·{' '}
              <IconPin size={14} className="text-pink-deep" /> {initialOrigin.shortLabel}
            </span>
          )}
        </div>
      </div>

      {/* 2. Interactive 3D festival map pinned onto the paper zine with masking tape */}
      <div className="relative mt-5">
        <MaskingTape rotate={-9} className="absolute -top-2.5 left-5 z-20 w-20" />
        <MaskingTape rotate={8} className="absolute -top-2.5 right-5 z-20 w-20" />
        <FestivalMap3DView
          allVenues={venues}
          candidateOptions={mapCandidates}
          activeCategory={showRankings ? effectiveCategory : null}
          startPoint={initialOrigin}
          chainedStops={chainedStops}
          previewVenueId={showRankings ? previewVenueId : null}
          routeConfirmed={Boolean(activeConfirmedRoute)}
          windowContext={windowContext}
          onSelectVenue={handleSelectFromMap}
        />
      </div>

      {/* 3. Itinerary road (when >= 1 stop added or active confirmed route exists) */}
      <AnimatePresence>
        {chainedStops.length > 0 ? (
          <motion.section
            key="itinerary"
            id="chained-itinerary-bar"
            {...motionKit.slapIn}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={motionKit.slap}
            className={cn(
              'sticker relative mt-5 space-y-4 p-4 text-ink',
              activeConfirmedRoute
                ? 'bg-arrow-soft'
                : !chainSummary.fitsInBudget
                  ? 'bg-pink-soft'
                  : 'bg-paper',
            )}
          >
            <PaperBurst trigger={routeBurstCount} />
            <div>
              <p className="text-[13px] font-extrabold tracking-[0.08em] uppercase">
                {activeConfirmedRoute
                  ? `Rută activă #${activeConfirmedRoute.passCode} · Queue virtual (+${activeConfirmedRoute.groupSize} pers.)`
                  : `Ruta ta (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
              </p>
              <p className="mt-1 font-mono text-[14px] font-bold tabular-nums">
                {windowContext
                  ? `Total: ${chainSummary.totalChainToConcertMinutes} / ${windowContext.usableBudgetMinutes} min (${
                      (chainSummary.reserveLeftMinutes ?? 0) >= 0
                        ? `+${chainSummary.reserveLeftMinutes} min rezervă`
                        : `${chainSummary.reserveLeftMinutes} min depășire`
                    })`
                  : `Durată totală estimată: ${chainSummary.elapsedMinutes} min`}
              </p>
            </div>

            {/* Mini road with stop stickers */}
            <ol className="relative flex flex-col gap-2.5 pl-7">
              <span
                aria-hidden="true"
                className="road-spine absolute top-1 bottom-1 left-[5px] w-4 rounded-[3px]"
              />
              <li className="relative">
                <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-ink px-2.5 py-1.5 font-mono text-[13px] font-bold text-paper">
                  <IconPin size={14} /> {initialOrigin.shortLabel}
                </span>
              </li>
              {chainSummary.stops.map((st) => {
                const confirmedStop = activeConfirmedRoute?.stops.find(
                  (s) => s.venueId === st.venue.id,
                );
                return (
                  <motion.li
                    key={st.venue.id}
                    layout={!motionKit.reduced}
                    {...motionKit.slapIn}
                    transition={motionKit.slap}
                    className="relative"
                  >
                    <span className="inline-flex max-w-full items-center gap-2 rounded-[10px] bg-pink px-2.5 py-1.5 text-[14px] font-extrabold text-ink ring-[2px] ring-ink">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-pink">
                        {st.stopIndex}
                      </span>
                      <span className="truncate">{st.venue.name}</span>
                      <span className="shrink-0 font-mono text-[12px] font-bold tabular-nums">
                        {confirmedStop?.status === 'CHECKED_IN'
                          ? `Validat (${confirmedStop.verifiedCount})`
                          : `${st.legDurationMinutes}m`}
                      </span>
                      {!activeConfirmedRoute ? (
                        <button
                          type="button"
                          aria-label={`Elimină ${st.venue.name}`}
                          onClick={() => handleRemoveStop(st.venue.id)}
                          className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-ink/15 cursor-pointer"
                        >
                          <X className="h-4 w-4" strokeWidth={3} />
                        </button>
                      ) : null}
                    </span>
                  </motion.li>
                );
              })}
              {windowContext ? (
                <li className="relative">
                  <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-ink px-2.5 py-1.5 font-mono text-[13px] font-bold text-arrow tabular-nums">
                    <IconStage size={14} /> {windowContext.toStage} ({chainSummary.walkToConcertMinutes}m mers)
                  </span>
                </li>
              ) : null}
            </ol>

            {!chainSummary.fitsInBudget && windowContext && !activeConfirmedRoute ? (
              <div role="alert" className="flex items-start gap-2 rounded-[10px] border-2 border-ink bg-pink-deep px-3 py-2.5 text-[14px] font-bold text-paper">
                <IconStop size={18} className="mt-0.5 shrink-0" />
                Cozile live s-au mărit și ruta depășește acum ținta ta la {windowContext.toStage}.
                Elimină o oprire ca să ajungi la timp.
              </div>
            ) : null}

            {routeError ? (
              <div role="alert" className="flex items-start gap-2 rounded-[10px] border-2 border-ink bg-pink-deep px-3 py-2.5 text-[14px] font-bold text-paper">
                <IconStop size={18} className="mt-0.5 shrink-0" />
                {routeError}
              </div>
            ) : null}

            {activeConfirmedRoute ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setQrExpanded((prev) => !prev)}
                    aria-expanded={qrExpanded}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border-2 border-ink bg-ink px-3 text-[13px] font-extrabold text-arrow cursor-pointer active:scale-95"
                  >
                    <QrCode className="h-4 w-4" />
                    <span>{qrExpanded ? 'Ascunde QR Pass' : 'Arată QR Pass'}</span>
                  </button>

                  <button
                    type="button"
                    id="cancel-confirmed-route-btn"
                    disabled={submittingRoute}
                    onClick={() => void handleCancelConfirmedRoute()}
                    className="inline-flex min-h-[44px] items-center rounded-[10px] border-2 border-ink bg-paper px-3 text-[13px] font-extrabold text-ink hover:bg-pink-soft cursor-pointer disabled:opacity-50"
                  >
                    Anulează ruta
                  </button>
                </div>

                {/* Printable serrated paper Queue Pass receipt */}
                <AnimatePresence initial={false}>
                  {qrExpanded ? (
                    <motion.div
                      key={activeConfirmedRoute.passCode}
                      initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, y: -22, scaleY: 0.88 }}
                      animate={{ opacity: 1, y: 0, scaleY: 1 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={motionKit.printOut}
                      data-testid="confirmed-route-pass-card"
                      style={{ transformOrigin: '50% 0%' }}
                      className="overflow-hidden drop-shadow-[0_8px_16px_rgb(20_20_20/0.22)]"
                    >
                      <div aria-hidden="true" className="receipt-tooth-top bg-paper" />
                      <div className="border-x-2 border-ink bg-paper px-4 py-3.5 text-ink">
                        <div className="flex items-center justify-between border-b-2 border-dashed border-ink/25 pb-2">
                          <span className="font-display text-[22px] leading-none text-pink" style={{ textShadow: '1.2px 1.2px 0 #2E33E6' }}>
                            Fast-Pass
                          </span>
                          <span className="stamp text-[10px]">REZERVAT LIVE</span>
                        </div>
                        <div className="mt-3 flex items-center gap-4">
                          <div className="shrink-0 rounded-[8px] border-2 border-ink bg-white p-2">
                            <QRCodeSVG
                              value={activeConfirmedRoute.passCode}
                              size={84}
                              bgColor="#FFFFFF"
                              fgColor="#141414"
                              level="M"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-mono text-[13px] font-bold text-ink">
                              Multi-stop · {activeConfirmedRoute.groupSize} pers.
                            </p>
                            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                              Cod unic{' '}
                              <strong
                                data-testid="confirmed-route-pass-code"
                                className="font-mono text-ultramarine"
                              >
                                #{activeConfirmedRoute.passCode}
                              </strong>
                              . Arată-l la check-in la fiecare oprire.
                            </p>
                          </div>
                        </div>
                      </div>
                      <div aria-hidden="true" className="receipt-tooth-bottom bg-paper" />
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  id="confirm-chained-route-btn"
                  disabled={submittingRoute || !chainSummary.fitsInBudget}
                  onClick={() => void handleConfirmRoute()}
                  className={cn(
                    'inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[16px] font-extrabold transition-transform',
                    chainSummary.fitsInBudget
                      ? 'road-sign sign-green hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer'
                      : 'bg-ink/10 text-ink/45 cursor-not-allowed',
                  )}
                >
                  <span>
                    {submittingRoute
                      ? 'Se emite cod unic...'
                      : `Pornește ruta (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
                  </span>
                  <ArrowRight className="h-5 w-5" strokeWidth={3} />
                </button>

                {!pickingAnotherStop &&
                (chainSummary.remainingBudgetForNextStop === null ||
                  chainSummary.remainingBudgetForNextStop >= 8) ? (
                  <button
                    type="button"
                    id="add-another-stop-btn"
                    onClick={handleStartAnotherStop}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[12px] bg-ink px-3 text-[14px] font-extrabold text-paper hover:bg-[#222] active:scale-[0.98] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" strokeWidth={3} />
                    <span>
                      Adaugă încă o oprire
                      {chainSummary.remainingBudgetForNextStop !== null
                        ? ` · ${chainSummary.remainingBudgetForNextStop}m rămași`
                        : ''}
                    </span>
                  </button>
                ) : null}
              </div>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>

      {/* 4. Live search */}
      {!activeConfirmedRoute ? (
        <div className="mt-5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-ink/60" />
            <input
              id="live-venue-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim()) {
                  setPickingAnotherStop(false);
                }
              }}
              placeholder="Caută burger, toaletă, video booth, bar..."
              aria-label="Caută locații live în festival"
              className="sticker min-h-[52px] w-full bg-paper pr-11 pl-12 text-[16px] font-semibold text-ink placeholder:text-ink/50 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Șterge căutarea"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-ink text-paper cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={3} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 5. Category-first entry */}
      {showCategoryIntentPicker ? (
        <section id="category-intent-picker" className="mt-6 space-y-4">
          <div>
            <BubbleText as="h2" className="text-[30px] leading-[1.05]">
              {chainedStops.length === 0
                ? 'Ce faci în pauza asta?'
                : `Ce mai adaugi după ${chainSummary.currentOriginLabel}?`}
            </BubbleText>
            <p className="mt-2 text-[15px] text-ink-2">
              {chainedStops.length === 0
                ? 'Alege o categorie. Vezi doar locațiile cu date live de la manageri.'
                : `Plecăm din ${chainSummary.currentOriginLabel}${
                    chainSummary.remainingBudgetForNextStop !== null
                      ? ` · Buget rămas: ${chainSummary.remainingBudgetForNextStop} min`
                      : ''
                  }.`}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {CATEGORY_ORDER.map((catId, i) => {
              const meta = CATEGORY_META[catId];
              const brand = CATEGORY_BRAND[catId];
              const Icon = CATEGORY_ICON[catId];
              const liveCnt = liveCountsByCategory[catId];
              return (
                <motion.button
                  key={catId}
                  type="button"
                  id={`intent-category-${catId}`}
                  onClick={() => handleChooseCategory(catId)}
                  {...motionKit.slapIn}
                  transition={{ ...motionKit.slap, delay: motionKit.reduced ? 0 : i * 0.05 }}
                  className={cn(
                    'road-sign flex min-h-[124px] flex-col justify-between p-3.5 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer',
                    `sign-${brand.tone}`,
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <Icon size={30} />
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums',
                        liveCnt > 0
                          ? 'bg-ink text-arrow'
                          : brand.tone === 'ink' || brand.tone === 'blue'
                            ? 'bg-paper/20 text-paper'
                            : 'bg-ink/15 text-ink',
                      )}
                    >
                      <LiveBeacon live={liveCnt > 0} />
                      {liveCnt > 0 ? `${liveCnt} LIVE` : 'Fără date'}
                    </span>
                  </span>
                  <span>
                    <span className="block text-[16px] leading-tight font-extrabold">
                      {meta.shortLabel}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug font-semibold opacity-80">
                      {meta.descriptionRo}
                    </span>
                  </span>
                </motion.button>
              );
            })}

            <motion.button
              type="button"
              id="intent-category-all"
              onClick={() => handleChooseCategory('all')}
              {...motionKit.slapIn}
              transition={{ ...motionKit.slap, delay: motionKit.reduced ? 0 : 0.25 }}
              className="road-sign sign-green flex min-h-[124px] flex-col justify-between p-3.5 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer"
            >
              <span className="flex items-center justify-between gap-2">
                <IconAll size={30} />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2 py-0.5 font-mono text-[11px] font-bold text-arrow tabular-nums">
                  <LiveBeacon live={totalLive > 0} />
                  {totalLive} LIVE
                </span>
              </span>
              <span>
                <span className="block text-[16px] leading-tight font-extrabold">Toate LIVE</span>
                <span className="mt-0.5 block text-[12px] leading-snug font-semibold opacity-80">
                  Compară toate locațiile active acum
                </span>
              </span>
            </motion.button>
          </div>
        </section>
      ) : null}

      {/* 6. Category switcher + slotted & ranked results */}
      {showRankings ? (
        <section className="mt-6 space-y-4">
          <div
            role="tablist"
            aria-label="Schimbă categoria"
            className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 py-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveCategory === 'all'}
              id="category-pill-all"
              onClick={() => setSelectedCategory('all')}
              className={cn(
                'road-sign inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3.5 text-[13px] font-extrabold cursor-pointer active:scale-95',
                effectiveCategory === 'all' ? 'sign-green' : 'sign-paper',
              )}
            >
              <IconAll size={16} />
              Toate
            </button>
            {CATEGORY_ORDER.map((catId) => {
              const brand = CATEGORY_BRAND[catId];
              const Icon = CATEGORY_ICON[catId];
              const active = effectiveCategory === catId;
              return (
                <button
                  key={catId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  id={`category-pill-${catId}`}
                  onClick={() => setSelectedCategory(catId)}
                  className={cn(
                    'road-sign inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3.5 text-[13px] font-extrabold cursor-pointer active:scale-95',
                    active ? `sign-${brand.tone}` : 'sign-paper',
                  )}
                >
                  <Icon size={16} />
                  {brand.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[17px] leading-tight font-extrabold text-ink">
              {chainedStops.length > 0
                ? `Oprirea #${chainedStops.length + 1} din ${chainSummary.currentOriginLabel}`
                : 'Locații live: traseu, coadă și sloturi'}
            </h2>
            <span className="shrink-0 font-mono text-[12px] font-bold text-ink-2 tabular-nums">
              {totalLiveMatchingCount} LIVE
            </span>
          </div>

          {totalLiveMatchingCount === 0 ? (
            <div id="cold-start-empty-state" className="sticker space-y-2 bg-paper p-5 text-center text-ink">
              <p className="text-[16px] font-extrabold">
                Niciun operator din categoria asta n-a introdus încă date live. Așteptăm
                actualizări în timp real…
              </p>
              <p className="text-[14px] leading-relaxed text-ink-2">
                Imediat ce un manager publică coada sau sloturile pe{' '}
                <span className="font-mono font-bold text-ultramarine">/staff</span>, lista și
                harta 3D se actualizează aici fără refresh.
              </p>
            </div>
          ) : null}

          {/* Slotted Venues (TIME_SLOTS mode — direct booking, standby & Smart Swap) */}
          {liveSlottedVenues.length > 0 ? (
            <div className="space-y-4">
              {liveSlottedVenues.map((sv) => (
                <SlottedVenueCard
                  key={sv.id}
                  venue={sv}
                  clientId={clientId}
                  groupSize={groupSize}
                  concertBufferMinutes={concertBufferMinutes}
                  festivalClockMinutes={festivalClockMinutes}
                  windowContext={windowContext}
                  selectedArtists={selectedArtists}
                  occupiedSlotIds={occupiedSlotSet}
                  lockedSwapSlotIds={lockedSwapSlotSet}
                  mySlotBookings={mySlotBookings}
                  myStandbyRequests={myStandbyRequests}
                  selected={previewVenueId === sv.id}
                  onSelect={setPreviewVenueId}
                  onOpenMyPasses={onOpenMyPasses}
                />
              ))}
            </div>
          ) : null}

          {allContinuousCandidates.length > 0 &&
          rankedResult.feasible.length === 0 &&
          liveSlottedVenues.length === 0 &&
          chainedStops.length === 0 &&
          windowContext ? (
            <div id="faleza-fallback-banner" className="road-sign sign-blue halftone-overlay anim-wave-bob relative overflow-hidden space-y-1.5 p-4">
              <p className="relative z-10 inline-flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] uppercase">
                <IconWave size={18} /> Recomandare SetRoute
              </p>
              <p className="relative z-10 text-[15px] leading-relaxed">
                Nu încape nicio oprire fără grabă. Plimbați-vă pe faleză direct spre{' '}
                <strong>{windowContext.toStage}</strong>.
              </p>
            </div>
          ) : null}

          {rankedResult.feasible.length > 0 ? (
            <div className="space-y-4">
              {rankedResult.feasible.map((opt) => (
                <VenueRankingCard
                  key={opt.venue.id}
                  option={opt}
                  groupSize={groupSize}
                  nextStopNumber={chainedStops.length + 1}
                  selected={previewVenueId === opt.venue.id}
                  windowContext={windowContext}
                  onSelect={setPreviewVenueId}
                  onAddToRoute={handleAddStop}
                />
              ))}
            </div>
          ) : null}

          {rankedResult.infeasible.length > 0 ? (
            <div className="space-y-3 pt-2">
              <p className="inline-flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] text-pink-deep uppercase">
                <IconStop size={16} /> Nu încap în timpul rămas
              </p>
              {rankedResult.infeasible.map((opt) => (
                <VenueRankingCard
                  key={opt.venue.id}
                  option={opt}
                  groupSize={groupSize}
                  nextStopNumber={chainedStops.length + 1}
                  selected={previewVenueId === opt.venue.id}
                  windowContext={windowContext}
                  onSelect={setPreviewVenueId}
                  onAddToRoute={handleAddStop}
                />
              ))}
            </div>
          ) : null}

          {totalOfflineCount > 0 ? (
            <p
              id="offline-venues-note"
              className="rounded-[12px] border-2 border-dashed border-ink/25 bg-paper px-3.5 py-3 text-center text-[13px] font-semibold text-ink-2"
            >
              {totalOfflineCount}{' '}
              {totalOfflineCount === 1
                ? 'locație din această selecție nu a transmis încă date live'
                : 'locații din această categorie nu au transmis încă date live'}
            </p>
          ) : null}
        </section>
      ) : null}
    </motion.div>
  );
}
