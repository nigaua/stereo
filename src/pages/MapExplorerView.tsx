import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  MapPin,
  Navigation,
  Plus,
  QrCode,
  Radio,
  Search,
  Waves,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  ENTRY_QR_ANCHOR,
  STAGE_ANCHORS,
  type LiveVenue,
  type MapAnchorPoint,
  type VenueCategory,
  type VenueCategoryFilter,
} from '@/data/mockVenues';
import {
  joinVenueQueue,
  leaveVenueQueue,
  useLiveVenues,
} from '@/hooks/useLiveVenues';
import {
  buildRoutePassCode,
  evaluateChainedRoute,
  rankCandidateVenues,
  type ActiveWindowContext,
} from '@/utils/routeCalculator';
import { FestivalMap3DView } from '@/components/map/FestivalMap3DView';
import { VenueRankingCard } from '@/components/VenueRankingCard';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.3 };

export interface MapExplorerViewProps {
  windowContext: ActiveWindowContext | null;
  groupSize: number;
  concertBufferMinutes: number;
  onBack: () => void;
}

export function MapExplorerView({
  windowContext,
  groupSize,
  concertBufferMinutes,
  onBack,
}: MapExplorerViewProps) {
  const { venues, connected } = useLiveVenues();

  // Category-first UX: null means user hasn't picked a category/search yet
  const [selectedCategory, setSelectedCategory] =
    useState<VenueCategoryFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pickingAnotherStop, setPickingAnotherStop] = useState(false);

  // Strictly default to Intrarea Principală (QR Scan), with optional toggle to previous concert stage
  const [usePreviousStageStart, setUsePreviousStageStart] = useState(false);

  // Multi-stop chained route IDs
  const [chainedStopIds, setChainedStopIds] = useState<string[]>([]);
  const [previewVenueId, setPreviewVenueId] = useState<string | null>(null);

  // Confirmed route (when client taps "Pornește ruta" and increments virtualQueue +G on server)
  const [confirmedStopIds, setConfirmedStopIds] = useState<string[] | null>(
    null,
  );
  const [submittingRoute, setSubmittingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [qrExpanded, setQrExpanded] = useState(true);

  const initialOrigin: MapAnchorPoint = useMemo(() => {
    if (usePreviousStageStart && windowContext) {
      return STAGE_ANCHORS[windowContext.fromStage];
    }
    return ENTRY_QR_ANCHOR;
  }, [usePreviousStageStart, windowContext]);

  // Resolve live venue objects for current chained stops so SSE updates recalculate chain live
  // (excluding our own +groupSize contribution once confirmed so we don't wait behind ourselves)
  const chainedStops: LiveVenue[] = useMemo(() => {
    const byId = new Map(venues.map((v) => [v.id, v]));
    const confirmedSet = new Set(confirmedStopIds ?? []);
    return chainedStopIds
      .map((id) => byId.get(id))
      .filter((v): v is LiveVenue => Boolean(v))
      .map((v) =>
        confirmedSet.has(v.id)
          ? { ...v, virtualQueue: Math.max(0, v.virtualQueue - groupSize) }
          : v,
      );
  }, [venues, chainedStopIds, confirmedStopIds, groupSize]);

  const chainSummary = useMemo(
    () =>
      evaluateChainedRoute({
        initialOrigin,
        stops: chainedStops,
        groupSize,
        windowContext,
      }),
    [initialOrigin, chainedStops, groupSize, windowContext],
  );

  const excludeVenueIds = useMemo(
    () => new Set(chainedStopIds),
    [chainedStopIds],
  );

  const hasActiveIntent =
    selectedCategory !== null || searchQuery.trim().length > 0;
  const effectiveCategory: VenueCategoryFilter = selectedCategory ?? 'all';

  const rankedResult = useMemo(
    () =>
      rankCandidateVenues({
        venues,
        currentOriginCoords: chainSummary.currentOriginCoords,
        groupSize,
        category: effectiveCategory,
        searchQuery,
        excludeVenueIds,
        remainingBudgetMinutes: chainSummary.remainingBudgetForNextStop,
        nextConcertStage: windowContext?.toStage ?? null,
      }),
    [
      venues,
      chainSummary.currentOriginCoords,
      chainSummary.remainingBudgetForNextStop,
      groupSize,
      effectiveCategory,
      searchQuery,
      excludeVenueIds,
      windowContext?.toStage,
    ],
  );

  const allCandidates = useMemo(
    () => [...rankedResult.feasible, ...rankedResult.infeasible],
    [rankedResult.feasible, rankedResult.infeasible],
  );

  // Auto-select top candidate for map route preview when intent is active
  useEffect(() => {
    if (!hasActiveIntent) {
      setPreviewVenueId(null);
      return;
    }
    if (
      !previewVenueId ||
      !allCandidates.some((c) => c.venue.id === previewVenueId)
    ) {
      setPreviewVenueId(allCandidates[0]?.venue.id ?? null);
    }
  }, [hasActiveIntent, allCandidates, previewVenueId]);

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
    if (chainedStopIds.includes(venueId)) return;

    if (selectedCategory === null || (selectedCategory !== 'all' && selectedCategory !== target.category)) {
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
    if (confirmedStopIds) return;
    setChainedStopIds((prev) => (prev.includes(venueId) ? prev : [...prev, venueId]));
    setPreviewVenueId(null);
    setSearchQuery('');
    setSelectedCategory(null);
    setPickingAnotherStop(false);
    setRouteError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRemoveStop = (venueId: string) => {
    if (confirmedStopIds) return;
    setChainedStopIds((prev) => prev.filter((id) => id !== venueId));
  };

  const handleStartAnotherStop = () => {
    setPickingAnotherStop(true);
    setSelectedCategory(null);
    setSearchQuery('');
  };

  const handleConfirmRoute = async () => {
    if (chainedStops.length === 0 || submittingRoute) return;
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      for (const stop of chainedStops) {
        await joinVenueQueue(stop.id, groupSize);
      }
      setConfirmedStopIds(chainedStops.map((s) => s.id));
      setQrExpanded(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? err.message
          : 'Nu am putut înregistra coada virtuală.',
      );
    } finally {
      setSubmittingRoute(false);
    }
  };

  const handleCancelConfirmedRoute = async () => {
    if (!confirmedStopIds || submittingRoute) return;
    setSubmittingRoute(true);
    setRouteError(null);
    try {
      for (const stopId of confirmedStopIds) {
        await leaveVenueQueue(stopId, groupSize);
      }
      setConfirmedStopIds(null);
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? err.message
          : 'Nu am putut elibera coada virtuală.',
      );
    } finally {
      setSubmittingRoute(false);
    }
  };

  const showCategoryIntentPicker =
    !confirmedStopIds &&
    (!hasActiveIntent || pickingAnotherStop) &&
    (chainedStops.length === 0 || pickingAnotherStop);

  const showRankings = !confirmedStopIds && hasActiveIntent && !pickingAnotherStop;

  const passCode = useMemo(
    () => buildRoutePassCode(chainedStops),
    [chainedStops],
  );

  return (
    <motion.div
      key="map-explorer"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={SPRING}
      className="pb-14"
    >
      {/* 1. Sticky Top Context Bar */}
      <div className="sticky top-0 z-30 -mx-4 px-4 pt-3 pb-2.5 bg-[#090D17]/95 backdrop-blur-xl border-b border-white/12 shadow-[0_8px_24px_rgba(0,0,0,0.55)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            id="back-to-schedule-btn"
            onClick={onBack}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-semibold text-white transition hover:bg-white/[0.1] active:scale-[0.97] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>Înapoi la program</span>
          </button>

          <div className="flex items-center gap-1.5">
            <span
              data-testid="live-sse-pill"
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-1 font-mono text-[10px] font-semibold',
                connected
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-amber-400/35 bg-amber-500/12 text-amber-200',
              )}
            >
              <Radio className="h-3 w-3" />
              <span>{connected ? 'LIVE' : 'SYNC'}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/12 px-2.5 py-1 text-[11px] font-semibold text-cyan-200">
              👥 {groupSize} • 📍 {initialOrigin.shortLabel}
            </span>
          </div>
        </div>

        {/* Budget / Window Pill + Optional Start Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {windowContext ? (
            <span className="inline-flex items-center rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-200 tabular-nums">
              Buget: {windowContext.usableBudgetMinutes}m →{' '}
              {windowContext.toStage} ({windowContext.targetArrivalHHMM})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#101522] px-2.5 py-1 text-[11px] text-night-secondary">
              <MapPin className="h-3 w-3 text-cyan-400" />
              Explorare liberă (buffer {concertBufferMinutes}m)
            </span>
          )}

          {windowContext && !confirmedStopIds ? (
            <button
              type="button"
              id="toggle-start-anchor-btn"
              onClick={() => setUsePreviousStageStart((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-[#101522] px-2 py-1 text-[11px] font-medium text-night-secondary hover:border-white/25 hover:text-white cursor-pointer"
            >
              <Navigation className="h-3 w-3 text-sky-400" />
              <span>
                {usePreviousStageStart
                  ? 'Plecare: Intrarea QR'
                  : `De la ${windowContext.fromStage}`}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 2. Interactive 3D Festival Map */}
      <div className="mt-3">
        <FestivalMap3DView
          allVenues={venues}
          candidateOptions={showRankings ? allCandidates : []}
          activeCategory={showRankings ? effectiveCategory : null}
          startPoint={initialOrigin}
          chainedStops={chainedStops}
          previewVenueId={showRankings ? previewVenueId : null}
          routeConfirmed={Boolean(confirmedStopIds)}
          windowContext={windowContext}
          onSelectVenue={handleSelectFromMap}
        />
      </div>

      {/* 3. Active Chained Multi-Stop Itinerary Bar (when >= 1 stop added) */}
      {chainedStops.length > 0 ? (
        <section
          id="chained-itinerary-bar"
          className={cn(
            'mt-3.5 rounded-2xl border p-4 space-y-3',
            confirmedStopIds
              ? 'border-emerald-400/50 bg-[#0C1F20] shadow-[0_12px_32px_-12px_rgba(16,185,129,0.5)]'
              : !chainSummary.fitsInBudget
                ? 'border-red-400/45 bg-[#1B1014]'
                : 'border-night-cobalt/45 bg-[#101B31]',
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                {confirmedStopIds
                  ? '✅ Rută pornită — Queue virtual rezervat (+' + groupSize + ' pers.)'
                  : `Ruta ta înlănțuită (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-white tabular-nums">
                {windowContext
                  ? `Total: ${chainSummary.totalChainToConcertMinutes} / ${windowContext.usableBudgetMinutes} min (${
                      (chainSummary.reserveLeftMinutes ?? 0) >= 0
                        ? `+${chainSummary.reserveLeftMinutes} min rezervă`
                        : `${chainSummary.reserveLeftMinutes} min depășire`
                    })`
                  : `Durată totală estimată: ${chainSummary.elapsedMinutes} min`}
              </p>
            </div>
          </div>

          {/* Chained Stops Visual Sequence */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center rounded-lg border border-cyan-400/30 bg-cyan-500/12 px-2 py-1 font-mono text-[11px] text-cyan-200">
              📍 {initialOrigin.shortLabel}
            </span>

            {chainSummary.stops.map((st) => (
              <span
                key={st.venue.id}
                className="inline-flex items-center gap-1"
              >
                <span className="text-night-muted">➔</span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0A0F1C] px-2 py-1 text-[11px] font-semibold text-white">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-night-cobalt font-mono text-[10px] font-bold text-white">
                    {st.stopIndex}
                  </span>
                  <span>{st.venue.name}</span>
                  <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                    ({st.legDurationMinutes}m)
                  </span>
                  {!confirmedStopIds ? (
                    <button
                      type="button"
                      aria-label={`Elimină ${st.venue.name}`}
                      onClick={() => handleRemoveStop(st.venue.id)}
                      className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded hover:bg-white/15 text-night-secondary hover:text-white cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </span>
              </span>
            ))}

            {windowContext ? (
              <span className="inline-flex items-center gap-1">
                <span className="text-night-muted">➔</span>
                <span className="inline-flex items-center rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-200 tabular-nums">
                  🎵 {windowContext.toStage} ({chainSummary.walkToConcertMinutes}m
                  mers)
                </span>
              </span>
            ) : null}
          </div>

          {!chainSummary.fitsInBudget && windowContext ? (
            <div className="rounded-xl border border-red-400/35 bg-red-500/14 px-3 py-2 text-xs text-red-200">
              ⛔ Cozile live s-au mărit și ruta depășește acum ținta ta la{' '}
              {windowContext.toStage}. Elimină o oprire pentru a ajunge la timp!
            </div>
          ) : null}

          {routeError ? (
            <div className="rounded-xl border border-red-400/35 bg-red-500/14 px-3 py-2 text-xs text-red-200">
              {routeError}
            </div>
          ) : null}

          {confirmedStopIds ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setQrExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>
                    {qrExpanded ? 'Ascunde QR Pass' : 'Arată QR Pass'}
                  </span>
                </button>

                <button
                  type="button"
                  id="cancel-confirmed-route-btn"
                  disabled={submittingRoute}
                  onClick={() => void handleCancelConfirmedRoute()}
                  className="rounded-lg border border-red-400/30 bg-red-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 cursor-pointer disabled:opacity-50"
                >
                  Anulează ruta
                </button>
              </div>

              {qrExpanded ? (
                <div className="flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#080C14] p-3">
                  <div className="shrink-0 rounded-xl bg-white p-2">
                    <QRCodeSVG
                      value={passCode}
                      size={76}
                      bgColor="#FFFFFF"
                      fgColor="#080A10"
                      level="M"
                    />
                  </div>
                  <div className="min-w-0 text-xs">
                    <p className="font-semibold text-white">
                      Fast-Pass Multi-Stop ({groupSize} pers.)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-night-secondary">
                      Cod:{' '}
                      <strong className="font-mono text-emerald-300">
                        {passCode}
                      </strong>{' '}
                      • Managerii locațiilor alese au primit instant{' '}
                      <strong className="text-white">+{groupSize}</strong> în
                      Queue virtual.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                id="confirm-chained-route-btn"
                disabled={submittingRoute || !chainSummary.fitsInBudget}
                onClick={() => void handleConfirmRoute()}
                className={cn(
                  'inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition',
                  chainSummary.fitsInBudget
                    ? 'bg-emerald-600 text-white shadow-[0_0_22px_-4px_rgba(16,185,129,0.7)] hover:bg-emerald-500 active:scale-[0.98] cursor-pointer'
                    : 'bg-white/10 text-night-muted cursor-not-allowed',
                )}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {submittingRoute
                    ? 'Se trimite la locații...'
                    : `Pornește ruta (${chainedStops.length} ${chainedStops.length === 1 ? 'oprire' : 'opriri'})`}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>

              {!pickingAnotherStop &&
              (chainSummary.remainingBudgetForNextStop === null ||
                chainSummary.remainingBudgetForNextStop >= 8) ? (
                <button
                  type="button"
                  id="add-another-stop-btn"
                  onClick={handleStartAnotherStop}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#0A0F1C] px-3 text-xs font-semibold text-sky-200 hover:border-sky-400/45 hover:text-white active:scale-[0.98] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    Adaugă încă o oprire (ex: Toaletă / Bar)
                    {chainSummary.remainingBudgetForNextStop !== null
                      ? ` • ${chainSummary.remainingBudgetForNextStop}m rămași`
                      : ''}
                  </span>
                </button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {/* 4. Live Auto-Refreshing Search Bar (always accessible while building route) */}
      {!confirmedStopIds ? (
        <div className="mt-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-night-muted" />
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
              placeholder="Caută burger, toaletă, roată, bar..."
              aria-label="Caută locații live în festival"
              className="min-h-[44px] w-full rounded-2xl border border-white/14 bg-[#101522] pr-9 pl-10 text-xs text-white placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Șterge căutarea"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-night-secondary hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 5. Category-First Entry Prompt ("Ce vrei să faci în pauza asta?") */}
      {showCategoryIntentPicker ? (
        <section id="category-intent-picker" className="mt-4 space-y-3">
          <div>
            <h2 className="text-base font-bold tracking-[-0.02em] text-white">
              {chainedStops.length === 0
                ? 'Ce vrei să faci în pauza asta?'
                : `Ce oprire mai adaugi după ${chainSummary.currentOriginLabel}?`}
            </h2>
            <p className="mt-0.5 text-xs text-night-secondary">
              {chainedStops.length === 0
                ? 'Alege o categorie ca să vezi doar locațiile cu date live de la manageri.'
                : `Plecăm acum din ${chainSummary.currentOriginLabel}${
                    chainSummary.remainingBudgetForNextStop !== null
                      ? ` • Buget rămas: ${chainSummary.remainingBudgetForNextStop} min`
                      : ''
                  }.`}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {CATEGORY_ORDER.map((catId) => {
              const meta = CATEGORY_META[catId];
              const liveCnt = liveCountsByCategory[catId];
              return (
                <button
                  key={catId}
                  type="button"
                  id={`intent-category-${catId}`}
                  onClick={() => handleChooseCategory(catId)}
                  className="group flex flex-col justify-between rounded-2xl border border-white/12 bg-[#101522] p-3.5 text-left transition hover:border-night-cobalt/65 hover:bg-[#151D30] active:scale-[0.98] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xl leading-none">{meta.emoji}</span>
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums',
                        liveCnt > 0
                          ? 'border-emerald-400/35 bg-emerald-500/14 text-emerald-300'
                          : 'border-white/10 bg-white/[0.04] text-night-muted',
                      )}
                    >
                      {liveCnt > 0 ? `🟢 ${liveCnt} LIVE` : '⚪ Fără date'}
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <p className="text-sm font-semibold text-white">
                      {meta.shortLabel}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-night-secondary">
                      {meta.descriptionRo}
                    </p>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              id="intent-category-all"
              onClick={() => handleChooseCategory('all')}
              className="group flex flex-col justify-between rounded-2xl border border-white/12 bg-[#101522] p-3.5 text-left transition hover:border-night-cobalt/65 hover:bg-[#151D30] active:scale-[0.98] cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xl leading-none">⚡</span>
                <span className="rounded-full border border-sky-400/30 bg-sky-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300 tabular-nums">
                  {venues.filter((v) => v.isLive && !excludeVenueIds.has(v.id))
                    .length}{' '}
                  LIVE
                </span>
              </div>
              <div className="mt-2.5">
                <p className="text-sm font-semibold text-white">Toate LIVE</p>
                <p className="mt-0.5 text-[11px] leading-snug text-night-secondary">
                  Compară toate locațiile active acum
                </p>
              </div>
            </button>
          </div>
        </section>
      ) : null}

      {/* 6. Compact Category Switcher + Live Ranked Results */}
      {showRankings ? (
        <section className="mt-4 space-y-3.5">
          {/* Quick Category Pills */}
          <div
            role="tablist"
            aria-label="Schimbă categoria"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveCategory === 'all'}
              id="category-pill-all"
              onClick={() => setSelectedCategory('all')}
              className={cn(
                'inline-flex min-h-[36px] shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition cursor-pointer',
                effectiveCategory === 'all'
                  ? 'border-night-cobalt bg-night-cobalt text-white'
                  : 'border-white/12 bg-[#101522] text-night-secondary hover:text-white',
              )}
            >
              ⚡ Toate
            </button>
            {CATEGORY_ORDER.map((catId) => {
              const meta = CATEGORY_META[catId];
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
                    'inline-flex min-h-[36px] shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'border-night-cobalt bg-night-cobalt text-white'
                      : 'border-white/12 bg-[#101522] text-night-secondary hover:text-white',
                  )}
                >
                  {meta.pillLabel}
                </button>
              );
            })}
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              {chainedStops.length > 0
                ? `Oprirea #${chainedStops.length + 1} din ${chainSummary.currentOriginLabel}`
                : 'Clasament live — Cel mai rapid până la scenă'}
            </h2>
            <span className="shrink-0 font-mono text-[11px] text-night-muted tabular-nums">
              {allCandidates.length} LIVE
            </span>
          </div>

          {/* Cold Start Empty Live State */}
          {allCandidates.length === 0 ? (
            <div
              id="cold-start-empty-state"
              className="rounded-2xl border border-white/12 bg-[#101522] p-5 text-center space-y-2"
            >
              <p className="text-sm font-semibold text-white">
                Niciun operator din categoria selectată nu a introdus încă date
                live. Așteptăm actualizări în timp real...
              </p>
              <p className="text-xs text-night-secondary leading-relaxed">
                Imediat ce un manager publică coada pe{' '}
                <span className="font-mono text-sky-300">/staff</span>, lista și
                harta 3D se actualizează automat aici fără refresh.
              </p>
            </div>
          ) : null}

          {/* Friendly "Plimbare pe faleză" Fallback when live venues exist but NONE fit in budget */}
          {allCandidates.length > 0 &&
          rankedResult.feasible.length === 0 &&
          chainedStops.length === 0 &&
          windowContext ? (
            <div
              id="faleza-fallback-banner"
              className="rounded-2xl border border-cyan-400/35 bg-[#0B1922] p-4 space-y-1.5"
            >
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                <Waves className="h-3.5 w-3.5" />
                <span>Recomandare SetRoute</span>
              </div>
              <p className="text-xs leading-relaxed text-cyan-50">
                🌊 Nu încape nicio oprire aici fără grabă — vă puteți plimba pe
                faleză direct spre <strong>{windowContext.toStage}</strong>!
              </p>
            </div>
          ) : null}

          {/* Feasible Live Ranked Cards */}
          {rankedResult.feasible.length > 0 ? (
            <div className="space-y-3">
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

          {/* Infeasible Live Cards (Red / Blocked) */}
          {rankedResult.infeasible.length > 0 ? (
            <div className="space-y-2.5 pt-1">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-red-300/80">
                ⛔ Nu încap în timpul rămas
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

          {/* Muted Footer Note for Offline Venues */}
          {rankedResult.offlineCount > 0 ? (
            <p
              id="offline-venues-note"
              className="rounded-xl border border-white/[0.07] bg-[#0B0F19] px-3.5 py-2.5 text-center text-[11px] text-night-muted"
            >
              {rankedResult.offlineCount}{' '}
              {rankedResult.offlineCount === 1
                ? 'locație din această selecție nu a transmis încă date live'
                : 'locații din această categorie nu au transmis încă date live'}
            </p>
          ) : null}
        </section>
      ) : null}
    </motion.div>
  );
}
