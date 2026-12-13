import { computeQueueRerouteAlerts } from '@/components/FanQuickNotificationsAndPasses';
import { useRef, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowRight, Plus, QrCode, Search, X } from 'lucide-react';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  formatFestivalMinutes,
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  STAGE_ANCHORS,
  type LiveVenue,
  type MapAnchorPoint,
  type VenueCategory,
  type VenueCategoryFilter,
} from '@/data/mockVenues';
import type { CrewProfile } from '@/core/domain/types';
import { resolveCrewFlowWindow } from '@/core/solver/feasibility';
import { sendFestivalCommand, useFestivalStore } from '@/hooks/useFestivalStore';
import {
  evaluateChainedRoute,
  rankCandidateVenues,
  type ActiveWindowContext,
} from '@/utils/routeCalculator';
import { FestivalMap3DView } from '@/components/map/FestivalMap3DView';
import { VenueRankingCard } from '@/components/VenueRankingCard';
import { HybridExperienceCard } from '@/components/HybridExperienceCard';
import { FlipNumber } from '@/components/brand/Brand';
import { PaperBurst } from '@/components/brand/PaperEffects';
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
  crewId: string;
  crew: CrewProfile;
  windowContext: ActiveWindowContext | null;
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
  crewId,
  crew,
  windowContext,
  initialFocusVenueId = null,
  onOpenMyPasses,
  onBack,
}: MapExplorerViewProps) {
  const motionKit = useBrandMotion();
  const pane = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const [raised, setRaised] = useState(Boolean(initialFocusVenueId));
  const [reveal, setReveal] = useState<{ id: string }>();
  const lastFocus = useRef<string | null>(null);
  function showPanelItem(id: string) {
    setRaised(true);
    setReveal({ id });
  }
  useEffect(() => {
    if (!reveal) return;
    const handle = requestAnimationFrame(() => {
      const card = document.getElementById(reveal.id);
      const scroll = pane.current;
      if (!card || !scroll) return;
      const top =
        scroll.scrollTop + card.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 10;
      scroll.scrollTo({ top, behavior: motionKit.reduced ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(handle);
  }, [reveal, motionKit.reduced]);

  const { snapshot, connected, myBookings, myFlowPasses, myStandbyRequests } = useFestivalStore(crewId);

  const venues = snapshot.venues;
  const groupSize = crew.groupSize;
  const concertBufferMinutes = crew.bufferMinutes;

  const [selectedCategory, setSelectedCategory] = useState<VenueCategoryFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pickingAnotherStop, setPickingAnotherStop] = useState(false);
  const [usePreviousStageStart, setUsePreviousStageStart] = useState(true);
  const [draftStopIds, setDraftStopIds] = useState<string[]>([]);
  const [previewVenueId, setPreviewVenueId] = useState<string | null>(null);
  const [cameraFocusVenueId, setCameraFocusVenueId] = useState<string | null>(initialFocusVenueId);
  const [submittingRoute, setSubmittingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [qrExpanded, setQrExpanded] = useState(true);
  const [routeBurstCount, setRouteBurstCount] = useState(0);

  const activeConfirmedFlowPass = myFlowPasses[0] ?? null;

  const crewFlowWindow = useMemo(
    () =>
      resolveCrewFlowWindow({
        crew,
        effectiveClockMin: snapshot.effectiveClockMin,
        effectiveLineup: snapshot.effectiveLineup,
      }),
    [crew, snapshot.effectiveClockMin, snapshot.effectiveLineup],
  );

  const effectiveWindowContext: ActiveWindowContext | null = useMemo(() => {
    if (windowContext) return windowContext;
    const toStage = activeConfirmedFlowPass?.nextStage ?? crewFlowWindow.nextConcertSet?.stage ?? null;
    const sameTargetConcertWindow =
      crewFlowWindow.nextConcertSet?.stage === toStage &&
      (activeConfirmedFlowPass?.targetArrivalMin == null ||
        crewFlowWindow.targetStageArrivalMin == null ||
        Math.abs(activeConfirmedFlowPass.targetArrivalMin - crewFlowWindow.targetStageArrivalMin) <= 60);
    const targetArrivalMinutes =
      (sameTargetConcertWindow
        ? crewFlowWindow.targetStageArrivalMin
        : activeConfirmedFlowPass?.targetArrivalMin) ?? null;
    const usableBudgetMinutes =
      (sameTargetConcertWindow
        ? crewFlowWindow.usableBudgetMinutes
        : activeConfirmedFlowPass?.usableBudgetMinutes) ?? null;

    if (!toStage || targetArrivalMinutes === null || usableBudgetMinutes === null) {
      return null;
    }

    const originId = activeConfirmedFlowPass?.originAnchorId ?? crewFlowWindow.originAnchorId;
    const fromStage =
      originId === 'Main Stage' || originId === 'Side Stage' || originId === 'Pulse Stage'
        ? originId
        : toStage;
    const originCoords = getZoneAnchor(originId).coords;
    const directStageWalkMinutes = getWalkMinutesBetweenCoords(
      originCoords,
      STAGE_ANCHORS[toStage].coords,
    );
    const netFreeAfterWalkMinutes = usableBudgetMinutes - directStageWalkMinutes;
    const departMin = crewFlowWindow.departMin;
    const nextSet = crewFlowWindow.nextConcertSet;
    const precedingSet = crewFlowWindow.precedingMustSeeSet ?? crewFlowWindow.boundOriginSet;

    return {
      id: `crew-live-window-${crew.id}`,
      startHHMM: formatFestivalMinutes(departMin),
      endHHMM: nextSet?.startHHMM ?? formatFestivalMinutes(targetArrivalMinutes + crew.bufferMinutes),
      targetArrivalHHMM: formatFestivalMinutes(targetArrivalMinutes),
      startMinutes: departMin,
      targetArrivalMinutes,
      rawGapMinutes: usableBudgetMinutes + crew.bufferMinutes,
      usableBudgetMinutes,
      bufferMinutes: crew.bufferMinutes,
      directStageWalkMinutes,
      netFreeAfterWalkMinutes,
      isShortPromenadeGap: netFreeAfterWalkMinutes < 10,
      fromStage,
      toStage,
      fromArtist: precedingSet?.artistName ?? getZoneAnchor(originId).shortLabel,
      toArtist: nextSet?.artistName ?? toStage,
    };
  }, [windowContext, activeConfirmedFlowPass, crewFlowWindow, crew.id, crew.bufferMinutes]);

  useEffect(() => {
    if (!initialFocusVenueId) {
      lastFocus.current = null;
      return;
    }
    if (lastFocus.current === initialFocusVenueId) return;
    const target = venues.find((v) => v.id === initialFocusVenueId);
    if (!target) return;
    lastFocus.current = target.id;
    if (activeConfirmedFlowPass) setRaised(false);
    else showPanelItem('venue-card-' + target.id);
    setSearchQuery('');
    setSelectedCategory(target.category);
    setPickingAnotherStop(false);
    setPreviewVenueId(target.id);
    setCameraFocusVenueId(target.id);
  }, [initialFocusVenueId, venues]);

  const initialOrigin: MapAnchorPoint = useMemo(() => {
    if (activeConfirmedFlowPass) {
      return getZoneAnchor(activeConfirmedFlowPass.originAnchorId);
    }
    if (usePreviousStageStart && windowContext) {
      return STAGE_ANCHORS[windowContext.fromStage];
    }
    return getZoneAnchor(crewFlowWindow.originAnchorId);
  }, [activeConfirmedFlowPass, usePreviousStageStart, windowContext, crewFlowWindow.originAnchorId]);

  const effectiveStopIds = useMemo(
    () => (activeConfirmedFlowPass ? activeConfirmedFlowPass.stops.map((s) => s.venueId) : draftStopIds),
    [activeConfirmedFlowPass, draftStopIds],
  );

  const chainedStops: LiveVenue[] = useMemo(() => {
    const byId = new Map(venues.map((v) => [v.id, v]));
    const enRouteConfirmedSet = new Set(
      activeConfirmedFlowPass
        ? activeConfirmedFlowPass.stops.filter((s) => s.status === 'EN_ROUTE').map((s) => s.venueId)
        : [],
    );
    const activeGroup = activeConfirmedFlowPass?.partySize ?? groupSize;

    return effectiveStopIds
      .map((id) => byId.get(id))
      .filter((v): v is LiveVenue => Boolean(v))
      .map((v) =>
        enRouteConfirmedSet.has(v.id)
          ? { ...v, virtualQueue: Math.max(0, v.virtualQueue - activeGroup) }
          : v,
      );
  }, [venues, effectiveStopIds, activeConfirmedFlowPass, groupSize]);

  // Include confirmed reservable session venues on the 3D map tube alongside flow stops!
  const mapRouteStops: LiveVenue[] = useMemo(() => {
    const byId = new Map(venues.map((v) => [v.id, v]));
    const out = [...chainedStops];
    for (const bk of myBookings) {
      const v = byId.get(bk.venueId);
      if (v && !out.some((x) => x.id === v.id)) {
        out.push(v);
      }
    }
    return out;
  }, [venues, chainedStops, myBookings]);

  const comparison = useMemo(() => {
    if (!initialFocusVenueId || !activeConfirmedFlowPass) return;
    const alert = computeQueueRerouteAlerts([activeConfirmedFlowPass], venues, snapshot).find(
      (a) => a.newVenue.id === initialFocusVenueId,
    );
    return alert
      ? mapRouteStops.map((v) => (v.id === alert.oldVenue.id ? alert.newVenue : v))
      : undefined;
  }, [initialFocusVenueId, activeConfirmedFlowPass, venues, snapshot, mapRouteStops]);
  const effectiveGroupSize = activeConfirmedFlowPass?.partySize ?? groupSize;

  const chainSummary = useMemo(
    () =>
      evaluateChainedRoute({
        initialOrigin,
        stops: chainedStops,
        groupSize: effectiveGroupSize,
        windowContext: effectiveWindowContext,
      }),
    [initialOrigin, chainedStops, effectiveGroupSize, effectiveWindowContext],
  );

  const excludeVenueIds = useMemo(() => new Set(effectiveStopIds), [effectiveStopIds]);

  const hasActiveIntent = selectedCategory !== null || searchQuery.trim().length > 0;
  const effectiveCategory: VenueCategoryFilter = selectedCategory ?? 'all';

  // Continuous-flow queue stops (PARALLEL_STATIONS)
  const continuousFlowVenues = useMemo(
    () => venues.filter((v) => v.serviceMode === 'PARALLEL_STATIONS'),
    [venues],
  );

  const rankedResult = useMemo(
    () =>
      rankCandidateVenues({
        venues: continuousFlowVenues,
        currentOriginCoords: chainSummary.currentOriginCoords,
        groupSize,
        category: effectiveCategory,
        searchQuery,
        excludeVenueIds,
        remainingBudgetMinutes: chainSummary.remainingBudgetForNextStop,
        nextConcertStage: effectiveWindowContext?.toStage ?? null,
      }),
    [
      continuousFlowVenues,
      chainSummary.currentOriginCoords,
      chainSummary.remainingBudgetForNextStop,
      groupSize,
      effectiveCategory,
      searchQuery,
      excludeVenueIds,
      effectiveWindowContext?.toStage,
    ],
  );

  // Discrete time-slotted experiences (BATCH_SESSION with equivalenceGroup)
  const matchingExperiences = useMemo(() => {
    const query = normalizeSearch(searchQuery);
    return venues.filter((v) => {
      if (v.serviceMode !== 'BATCH_SESSION' || !v.equivalenceGroup) return false;
      if (effectiveCategory !== 'all' && v.category !== effectiveCategory) {
        return false;
      }
      if (!query) return true;
      const meta = CATEGORY_META[v.category];
      const hay = normalizeSearch(
        `${v.name} ${v.tagline} ${meta.labelRo} ${meta.shortLabel} ${v.category} rezervare slot tura`,
      );
      return hay.includes(query);
    });
  }, [venues, effectiveCategory, searchQuery]);

  const liveExperiences = useMemo(
    () => matchingExperiences.filter((v) => v.isLive),
    [matchingExperiences],
  );
  const offlineExperienceCount = matchingExperiences.length - liveExperiences.length;
  const totalOfflineCount = rankedResult.offlineCount + offlineExperienceCount;

  const allContinuousCandidates = useMemo(
    () => [...rankedResult.feasible, ...rankedResult.infeasible],
    [rankedResult.feasible, rankedResult.infeasible],
  );

  const totalLiveMatchingCount = allContinuousCandidates.length + liveExperiences.length;

  useEffect(() => {
    if (!hasActiveIntent) {
      setPreviewVenueId(null);
      return;
    }
    const validIds = new Set([
      ...liveExperiences.map((v) => v.id),
      ...allContinuousCandidates.map((c) => c.venue.id),
    ]);
    if (!previewVenueId || !validIds.has(previewVenueId)) {
      setPreviewVenueId(liveExperiences[0]?.id ?? allContinuousCandidates[0]?.venue.id ?? null);
    }
  }, [hasActiveIntent, liveExperiences, allContinuousCandidates, previewVenueId]);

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
    showPanelItem('category-pill-all');
    setPickingAnotherStop(false);
  };

  const handleSelectFromMap = (venueId: string) => {
    const target = venues.find((v) => v.id === venueId);
    if (!target || !target.isLive) return;
    if (effectiveStopIds.includes(venueId)) {
      showPanelItem('chained-itinerary-bar');
      return;
    }
    if (activeConfirmedFlowPass) {
      setCameraFocusVenueId(venueId);
      setRaised(false);
      return;
    }
    setSearchQuery('');

    if (
      selectedCategory === null ||
      (selectedCategory !== 'all' && selectedCategory !== target.category)
    ) {
      setSelectedCategory(target.category);
    }
    setPickingAnotherStop(false);
    setPreviewVenueId(venueId);
    setCameraFocusVenueId(venueId);

    showPanelItem('venue-card-' + venueId);
  };

  const handleAddStop = (venueId: string) => {
    if (activeConfirmedFlowPass) return;
    setDraftStopIds((prev) => (prev.includes(venueId) ? prev : [...prev, venueId]));
    setPreviewVenueId(null);
    setSearchQuery('');
    setSelectedCategory(null);
    setPickingAnotherStop(false);
    setRouteError(null);
    showPanelItem('chained-itinerary-bar');
  };

  const handleRemoveStop = (venueId: string) => {
    if (activeConfirmedFlowPass) return;
    setDraftStopIds((prev) => prev.filter((id) => id !== venueId));
  };

  const handleStartAnotherStop = () => {
    setPickingAnotherStop(true);
    showPanelItem('category-intent-picker');
    setSelectedCategory(null);
    setSearchQuery('');
  };

  const handleConfirmRoute = async () => {
    if (chainedStops.length === 0 || submittingRoute || activeConfirmedFlowPass) {
      return;
    }
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      await sendFestivalCommand({
        type: 'CREATE_FLOW_PASS',
        crewId,
        stopVenueIds: chainedStops.map((s) => s.id),
        originAnchorId: initialOrigin.id,
        nextStage: effectiveWindowContext?.toStage ?? null,
        targetArrivalMin: effectiveWindowContext?.targetArrivalMinutes ?? null,
        usableBudgetMinutes: effectiveWindowContext?.usableBudgetMinutes ?? null,
      });
      setDraftStopIds([]);
      setQrExpanded(true);
      setRouteBurstCount((c) => c + 1);
      showPanelItem('chained-itinerary-bar');
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'Nu am putut salva traseul.');
    } finally {
      setSubmittingRoute(false);
    }
  };

  const handleCancelConfirmedRoute = async () => {
    if (!activeConfirmedFlowPass || submittingRoute) return;
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      await sendFestivalCommand({
        type: 'CANCEL_FLOW_PASS',
        flowPassId: activeConfirmedFlowPass.id,
        actorCrewId: crewId,
      });
      setDraftStopIds([]);
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'Nu am putut anula traseul.');
    } finally {
      setSubmittingRoute(false);
    }
  };

  const showCategoryIntentPicker =
    !activeConfirmedFlowPass &&
    (!hasActiveIntent || pickingAnotherStop) &&
    (chainedStops.length === 0 || pickingAnotherStop);

  const showRankings = !activeConfirmedFlowPass && hasActiveIntent && !pickingAnotherStop;

  const totalLive = venues.filter((v) => v.isLive && !excludeVenueIds.has(v.id)).length;

  const mapCandidates = useMemo(
    () => (showRankings ? allContinuousCandidates : []),
    [showRankings, allContinuousCandidates],
  );

  return (
    <motion.div
      key="map-explorer"
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className={raised ? 'atlas raised' : 'atlas'}
    >
      <div className="atlas-world">
        <FestivalMap3DView
          allVenues={venues}
          candidateOptions={mapCandidates}
          activeCategory={showRankings ? effectiveCategory : null}
          startPoint={initialOrigin}
          chainedStops={mapRouteStops}
          alternativeStops={comparison}
          previewVenueId={activeConfirmedFlowPass ? null : previewVenueId}
          cameraFocusVenueId={comparison ? null : cameraFocusVenueId}
          routeConfirmed={Boolean(activeConfirmedFlowPass) || myBookings.length > 0}
          windowContext={effectiveWindowContext}
          onSelectVenue={handleSelectFromMap}
        />
      </div>

      <section className="atlas-panel">
        <button
          className="atlas-handle"
          aria-label="Reglează înălțimea panoului"
          aria-expanded={raised}
          onPointerDown={(e) => {
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            if (drag.current !== null) {
              const d = e.clientY - drag.current;
              setRaised(Math.abs(d) < 12 ? !raised : d < 0);
            }
            drag.current = null;
          }}
          onClick={(e) => {
            if (e.detail === 0) setRaised(!raised);
          }}
        >
          <span />
        </button>
        <div className="atlas-scroll" ref={pane}>
          <div className="atlas-meta space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                id="back-to-schedule-btn"
                onClick={onBack}
                className="road-sign sign-paper inline-flex min-h-[44px] items-center gap-2 px-3 text-[13px] font-extrabold whitespace-nowrap cursor-pointer active:scale-95"
              >
                <IconUTurn size={18} />
                <span>Program</span>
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
              {effectiveWindowContext ? (
                <span className="road-sign sign-pink-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 font-mono text-[13px] font-bold whitespace-nowrap tabular-nums">
                  Pauză <FlipNumber value={effectiveWindowContext.usableBudgetMinutes} />m →{' '}
                  {effectiveWindowContext.toStage} ({effectiveWindowContext.targetArrivalHHMM})
                </span>
              ) : (
                <span className="road-sign sign-paper inline-flex min-h-[38px] items-center gap-2 px-3 text-[13px] font-bold">
                  <IconPin size={15} className="text-ultramarine" />
                  Plecare: {initialOrigin.shortLabel} · rezervă {concertBufferMinutes}m
                </span>
              )}

              {windowContext && !activeConfirmedFlowPass ? (
                <button
                  type="button"
                  id="toggle-start-anchor-btn"
                  onClick={() => setUsePreviousStageStart((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 text-[13px] font-bold whitespace-nowrap text-ink shadow-[0_2px_6px_rgb(20_20_20/0.12)] hover:bg-pink-soft cursor-pointer"
                >
                  <IconPin size={15} className="text-pink-deep" />
                  <span>
                    Din: {initialOrigin.shortLabel}
                    <span className="ml-1.5 text-ink-2">· schimbă</span>
                  </span>
                </button>
              ) : (
                <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 text-[13px] font-bold text-ink">
                  <IconUsers size={14} className="text-ultramarine" /> {effectiveGroupSize} pers.
                </span>
              )}
            </div>
          </div>

          {/* 3. Multi-stop Queue Itinerary card */}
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
                  activeConfirmedFlowPass
                    ? 'bg-arrow-soft'
                    : !chainSummary.fitsInBudget
                      ? 'bg-pink-soft'
                      : 'bg-paper',
                )}
              >
                <PaperBurst trigger={routeBurstCount} />
                <div>
                  <p className="text-[13px] font-extrabold tracking-[0.08em] uppercase">
                    {activeConfirmedFlowPass
                      ? `Traseu activ ${activeConfirmedFlowPass.passCode}`
                      : `Traseul tău (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
                  </p>
                  <p className="mt-1 font-mono text-[14px] font-bold tabular-nums">
                    {effectiveWindowContext
                      ? `Durată cu tot cu drum: ${chainSummary.totalChainToConcertMinutes} / ${effectiveWindowContext.usableBudgetMinutes} min`
                      : `Durată estimată: ~${chainSummary.elapsedMinutes} min`}
                  </p>
                </div>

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
                    const confirmedStop = activeConfirmedFlowPass?.stops.find(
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
                              ? `Intrat (${confirmedStop.verifiedArrivedCount})`
                              : `${st.legDurationMinutes}m`}
                          </span>
                          {!activeConfirmedFlowPass ? (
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
                  {effectiveWindowContext ? (
                    <li className="relative">
                      <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-ink px-2.5 py-1.5 font-mono text-[13px] font-bold text-arrow tabular-nums">
                        <IconStage size={14} /> {effectiveWindowContext.toStage} (
                        {chainSummary.walkToConcertMinutes}m drum)
                      </span>
                    </li>
                  ) : null}
                </ol>

                {!chainSummary.fitsInBudget && effectiveWindowContext && !activeConfirmedFlowPass ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[10px] border-2 border-ink bg-pink-deep px-3 py-2.5 text-[14px] font-bold text-paper"
                  >
                    <IconStop size={18} className="mt-0.5 shrink-0" />
                    Depășește timpul până la {effectiveWindowContext.toStage}. Scoate o oprire ca să
                    ajungi liniștit.
                  </div>
                ) : null}

                {routeError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[10px] border-2 border-ink bg-pink-deep px-3 py-2.5 text-[14px] font-bold text-paper"
                  >
                    <IconStop size={18} className="mt-0.5 shrink-0" />
                    {routeError}
                  </div>
                ) : null}

                {activeConfirmedFlowPass ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setQrExpanded((prev) => !prev)}
                        aria-expanded={qrExpanded}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border-2 border-ink bg-ink px-3 text-[13px] font-extrabold text-arrow cursor-pointer active:scale-95"
                      >
                        <QrCode className="h-4 w-4" />
                        <span>{qrExpanded ? 'Ascunde QR' : 'Arată QR'}</span>
                      </button>

                      <button
                        type="button"
                        id="cancel-confirmed-route-btn"
                        disabled={submittingRoute}
                        onClick={() => void handleCancelConfirmedRoute()}
                        className="inline-flex min-h-[44px] items-center rounded-[10px] border-2 border-ink bg-paper px-3 text-[13px] font-extrabold text-ink hover:bg-pink-soft cursor-pointer disabled:opacity-50"
                      >
                        Anulează
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {qrExpanded ? (
                        <motion.div
                          key={activeConfirmedFlowPass.passCode}
                          initial={
                            motionKit.reduced ? { opacity: 0 } : { opacity: 0, y: -22, scaleY: 0.88 }
                          }
                          animate={{ opacity: 1, y: 0, scaleY: 1 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={motionKit.glide}
                          data-testid="confirmed-route-pass-card"
                          style={{ transformOrigin: '50% 0%' }}
                          className="overflow-hidden drop-shadow-[0_8px_16px_rgb(20_20_20/0.22)]"
                        >
                          <div aria-hidden="true" className="receipt-tooth-top bg-paper" />
                          <div className="border-x-2 border-ink bg-paper px-4 py-3.5 text-ink">
                            <div className="flex items-center justify-between border-b-2 border-dashed border-ink/25 pb-2">
                              <span className="font-display text-[22px] leading-none text-pink">
                                Bilet de acces
                              </span>
                              <span className="stamp text-[10px]">COADĂ ACTIVĂ</span>
                            </div>
                            <div className="mt-3 flex items-center gap-4">
                              <div className="shrink-0 rounded-[8px] overflow-hidden">
                                <QRCodeSVG
                                  value={activeConfirmedFlowPass.passCode}
                                  size={102}
                                  marginSize={4}
                                  bgColor="#FFFFFF"
                                  fgColor="#141414"
                                  level="M"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="font-mono text-[13px] font-bold text-ink">
                                  {activeConfirmedFlowPass.partySize} pers.
                                </p>
                                <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                                  Cod{' '}
                                  <strong
                                    data-testid="confirmed-route-pass-code"
                                    className="font-mono text-ultramarine"
                                  >
                                    {activeConfirmedFlowPass.passCode}
                                  </strong>
                                  . Arată-l la sosire.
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
                        'inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[15px] font-extrabold transition-transform',
                        chainSummary.fitsInBudget
                          ? 'road-sign sign-green hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer'
                          : 'bg-ink/10 text-ink/45 cursor-not-allowed',
                      )}
                    >
                      <span>
                        {submittingRoute
                          ? 'Se salvează...'
                          : `Confirmă ruta (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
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
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] bg-ink px-3 text-[14px] font-extrabold text-paper hover:bg-asphalt-raised active:scale-[0.98] cursor-pointer"
                      >
                        <Plus className="h-4 w-4" strokeWidth={3} />
                        <span>Adaugă încă o oprire</span>
                      </button>
                    ) : null}
                  </div>
                )}
              </motion.section>
            ) : null}
          </AnimatePresence>

          {/* 4. Quick Search */}
          {!activeConfirmedFlowPass ? (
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
                  placeholder="Caută video booth, VR, burger, toaletă, bar..."
                  aria-label="Caută locații în festival"
                  className="sticker min-h-[50px] w-full bg-paper pr-11 pl-12 text-[16px] font-semibold text-ink placeholder:text-ink/50 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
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

          {/* 5. Category tiles */}
          {showCategoryIntentPicker ? (
            <section id="category-intent-picker" className="mt-5 space-y-3.5">
              <div>
                <h2 className="text-[28px] leading-[1.05]">
                  {chainedStops.length === 0
                    ? 'Ce vrei să faci?'
                    : `Ce mai adaugi după ${chainSummary.currentOriginLabel}?`}
                </h2>
                <p className="mt-1.5 text-[14px] font-medium text-ink-2">
                  Alege o categorie sau descrie ce cauți în „Plan rapid”.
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
                      transition={{
                        ...motionKit.slap,
                        delay: motionKit.reduced ? 0 : i * 0.04,
                      }}
                      className={cn(
                        'road-sign flex min-h-[116px] flex-col justify-between p-3.5 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer',
                        `sign-${brand.tone}`,
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <Icon size={28} />
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums',
                            liveCnt > 0
                              ? 'bg-ink text-arrow'
                              : brand.tone === 'paper' || brand.tone === 'blue'
                                ? 'bg-paper/20 text-paper'
                                : 'bg-ink/15 text-ink',
                          )}
                        >
                          <LiveBeacon live={liveCnt > 0} />
                          {liveCnt > 0 ? `${liveCnt} LIVE` : 'Offline'}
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
                  transition={{
                    ...motionKit.slap,
                    delay: motionKit.reduced ? 0 : 0.2,
                  }}
                  className="road-sign sign-green flex min-h-[116px] flex-col justify-between p-3.5 text-left transition-transform hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer"
                >
                  <span className="flex items-center justify-between gap-2">
                    <IconAll size={28} />
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2 py-0.5 font-mono text-[11px] font-bold text-arrow tabular-nums">
                      <LiveBeacon live={totalLive > 0} />
                      {totalLive} LIVE
                    </span>
                  </span>
                  <span>
                    <span className="block text-[16px] leading-tight font-extrabold">
                      Toate locațiile
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug font-semibold opacity-80">
                      Vezi toate opțiunile disponibile
                    </span>
                  </span>
                </motion.button>
              </div>
            </section>
          ) : null}

          {/* 6. Results list */}
          {showRankings ? (
            <section className="mt-5 space-y-4">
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

              {totalLiveMatchingCount === 0 ? (
                <div
                  id="cold-start-empty-state"
                  className="sticker space-y-2 bg-paper p-5 text-center text-ink"
                >
                  <p className="text-[16px] font-extrabold">
                    Nicio locație activă în această categorie momentan
                  </p>
                  <p className="text-[14px] leading-relaxed text-ink-2">
                    Imediat ce un operator pornește locația pe{' '}
                    <span className="font-mono font-bold text-ultramarine">/staff</span>, apare aici
                    instant.
                  </p>
                </div>
              ) : null}

              {/* Time-Slotted Experiences (Video Booth West & East, VR Arena, Giant Wheel, Custom Sneaker Bar) */}
              {liveExperiences.length > 0 ? (
                <div className="space-y-4">
                  {liveExperiences.map((expVenue) => (
                    <HybridExperienceCard
                      key={expVenue.id}
                      venue={expVenue}
                      crew={crew}
                      snapshot={snapshot}
                      myBookings={myBookings}
                      myStandbyRequests={myStandbyRequests}
                      selected={previewVenueId === expVenue.id}
                      onSelect={(id) => {
                        setPreviewVenueId(id);
                        setCameraFocusVenueId(id);
                      }}
                      onOpenPasses={onOpenMyPasses}
                    />
                  ))}
                </div>
              ) : null}

              {allContinuousCandidates.length > 0 &&
              rankedResult.feasible.length === 0 &&
              liveExperiences.length === 0 &&
              chainedStops.length === 0 &&
              effectiveWindowContext ? (
                <div
                  id="faleza-fallback-banner"
                  className="road-sign sign-blue halftone-overlay anim-wave-bob relative overflow-hidden space-y-1.5 p-4"
                >
                  <p className="relative z-10 inline-flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] uppercase">
                    <IconWave size={18} /> Sfat rapid
                  </p>
                  <p className="relative z-10 text-[15px] leading-relaxed">
                    Timpul e scurt — mergeți direct pe faleză spre{' '}
                    <strong>{effectiveWindowContext.toStage}</strong>.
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
                      windowContext={effectiveWindowContext}
                      onSelect={(id) => {
                        setPreviewVenueId(id);
                        setCameraFocusVenueId(id);
                      }}
                      onAddToRoute={handleAddStop}
                    />
                  ))}
                </div>
              ) : null}

              {rankedResult.infeasible.length > 0 ? (
                <div className="space-y-3 pt-2">
                  <p className="inline-flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] text-pink-deep uppercase">
                    <IconStop size={16} /> Prea lente pentru pauza actuală
                  </p>
                  {rankedResult.infeasible.map((opt) => (
                    <VenueRankingCard
                      key={opt.venue.id}
                      option={opt}
                      groupSize={groupSize}
                      nextStopNumber={chainedStops.length + 1}
                      selected={previewVenueId === opt.venue.id}
                      windowContext={effectiveWindowContext}
                      onSelect={(id) => {
                        setPreviewVenueId(id);
                        setCameraFocusVenueId(id);
                      }}
                      onAddToRoute={handleAddStop}
                    />
                  ))}
                </div>
              ) : null}

              {totalOfflineCount > 0 ? (
                <p className="rounded-[12px] border-2 border-dashed border-ink/25 bg-paper px-3.5 py-3 text-center text-[13px] font-semibold text-ink-2">
                  {totalOfflineCount}{' '}
                  {totalOfflineCount === 1
                    ? 'locație este închisă momentan'
                    : 'locații sunt închise momentan'}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      </section>
    </motion.div>
  );
}
