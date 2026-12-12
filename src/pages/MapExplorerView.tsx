import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, CheckCircle2, MapPin, Navigation, QrCode, X } from 'lucide-react';
import {
  CATEGORY_FILTERS,
  ENTRY_QR_ANCHOR,
  STAGE_ANCHORS,
  type MapAnchorPoint,
  type VenueCategoryFilter,
} from '@/data/mockVenues';
import { useVenueTelemetry } from '@/store/venueTelemetryStore';
import {
  buildMockPassCode,
  calculateVenueRanking,
  type ActiveWindowContext,
} from '@/utils/activityCalculator';
import { FestivalMap3DView } from '@/components/map/FestivalMap3DView';
import { VenueRankingCard } from '@/components/VenueRankingCard';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.3 };

export interface MapExplorerViewProps {
  windowContext: ActiveWindowContext | null;
  onBack: () => void;
}

export function MapExplorerView({
  windowContext,
  onBack,
}: MapExplorerViewProps) {
  const venues = useVenueTelemetry();
  const [activeCategory, setActiveCategory] =
    useState<VenueCategoryFilter>('all');

  // Strictly default to Intrarea Principală (QR Scan), with optional toggle to previous concert stage
  const [usePreviousStageStart, setUsePreviousStageStart] = useState(false);

  const startPoint: MapAnchorPoint = useMemo(() => {
    if (usePreviousStageStart && windowContext) {
      return STAGE_ANCHORS[windowContext.fromStage];
    }
    return ENTRY_QR_ANCHOR;
  }, [usePreviousStageStart, windowContext]);

  const rankedVenues = useMemo(
    () =>
      calculateVenueRanking({
        venues,
        startPoint,
        category: activeCategory,
        windowContext,
      }),
    [venues, startPoint, activeCategory, windowContext],
  );

  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(
    () => rankedVenues[0]?.venue.id ?? null,
  );
  const [lockedVenueId, setLockedVenueId] = useState<string | null>(null);
  const [qrExpanded, setQrExpanded] = useState(true);

  // Keep a valid selected venue when category filter changes
  useEffect(() => {
    if (
      !selectedVenueId ||
      !rankedVenues.some((r) => r.venue.id === selectedVenueId)
    ) {
      setSelectedVenueId(rankedVenues[0]?.venue.id ?? null);
    }
  }, [rankedVenues, selectedVenueId]);

  const lockedRanked = useMemo(() => {
    if (!lockedVenueId) return null;
    const allRanked = calculateVenueRanking({
      venues,
      startPoint,
      category: 'all',
      windowContext,
    });
    return allRanked.find((r) => r.venue.id === lockedVenueId) ?? null;
  }, [lockedVenueId, venues, startPoint, windowContext]);

  const handleSelectFromMap = (venueId: string) => {
    // If tapped building is outside current category filter, switch to 'all' so its card is visible
    const tappedVenue = venues.find((v) => v.id === venueId);
    if (
      tappedVenue &&
      activeCategory !== 'all' &&
      tappedVenue.category !== activeCategory
    ) {
      setActiveCategory('all');
    }
    setSelectedVenueId(venueId);

    window.setTimeout(() => {
      const cardEl = document.getElementById(`venue-card-${venueId}`);
      cardEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleLockRoute = (venueId: string) => {
    setSelectedVenueId(venueId);
    setLockedVenueId(venueId);
    setQrExpanded(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <motion.div
      key="map-explorer"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={SPRING}
      className="pb-12"
    >
      {/* 1. Top Context Bar */}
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

          <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/12 px-2.5 py-1 text-[11px] font-semibold text-cyan-200">
            Start: 📍 {startPoint.shortLabel}
          </span>
        </div>

        {/* Window Pill + Optional Start Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {windowContext ? (
            <span className="inline-flex items-center rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-200 tabular-nums">
              Fereastră: {windowContext.windowMinutes} min până la{' '}
              {windowContext.toStage}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#101522] px-2.5 py-1 text-[11px] text-night-secondary">
              <MapPin className="h-3 w-3 text-cyan-400" />
              Explorare liberă de la Intrarea Principală
            </span>
          )}

          {windowContext ? (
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
                  : `Plecare de la ${windowContext.fromStage}`}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 2. Interactive 3D Festival Map Viewport */}
      <div className="mt-3">
        <FestivalMap3DView
          allVenues={venues}
          rankedVenues={rankedVenues}
          activeCategory={activeCategory}
          startPoint={startPoint}
          selectedVenueId={selectedVenueId}
          lockedVenueId={lockedVenueId}
          windowContext={windowContext}
          onSelectVenue={handleSelectFromMap}
        />
      </div>

      {/* Active Locked Route Banner & Mock Check-in QR Preview */}
      {lockedRanked ? (
        <div
          id="active-route-banner"
          className="mt-3.5 rounded-2xl border border-emerald-400/45 bg-[#0D1F21] p-4 shadow-[0_12px_32px_-12px_rgba(16,185,129,0.45)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Traseu activ către {lockedRanked.venue.name} • Plecare de la{' '}
                  {startPoint.shortLabel}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-emerald-100/80 tabular-nums">
                🚶 {lockedRanked.walkMinutes} min mers • ⏳{' '}
                {lockedRanked.queueWaitMinutes} min coadă • 🎯 gata în{' '}
                {lockedRanked.totalCompletionMinutes} min
              </p>
            </div>

            <button
              type="button"
              aria-label="Anulează traseul activ"
              onClick={() => setLockedVenueId(null)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/[0.06] text-night-secondary hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setQrExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>
                {qrExpanded
                  ? 'Ascunde codul Check-in'
                  : 'Arată codul QR Check-in'}
              </span>
            </button>
            <span className="font-mono text-xs font-bold tracking-wider text-white">
              {buildMockPassCode(lockedRanked.venue)}
            </span>
          </div>

          {qrExpanded ? (
            <div className="mt-3 flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#080C14] p-3">
              <div className="shrink-0 rounded-xl bg-white p-2">
                <QRCodeSVG
                  value={buildMockPassCode(lockedRanked.venue)}
                  size={74}
                  bgColor="#FFFFFF"
                  fgColor="#080A10"
                  level="M"
                />
              </div>
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-white">
                  Pass rapid la {lockedRanked.venue.name}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-night-secondary">
                  Prezintă codul{' '}
                  <strong className="font-mono text-emerald-300">
                    {buildMockPassCode(lockedRanked.venue)}
                  </strong>{' '}
                  la intrare — pregătit pentru validarea live în Staff Dashboard
                  (Pasul 3).
                </p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 3. Category Filter Pills */}
      <div className="mt-4">
        <div
          role="tablist"
          aria-label="Filtrează activitățile după categorie"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {CATEGORY_FILTERS.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                id={`category-filter-${cat.id}`}
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  'inline-flex min-h-[38px] shrink-0 items-center rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.97] cursor-pointer',
                  isActive
                    ? 'border-night-cobalt bg-night-cobalt text-white shadow-[0_0_18px_-4px_rgba(59,130,246,0.6)]'
                    : 'border-white/12 bg-[#101522] text-night-secondary hover:border-white/25 hover:text-white',
                )}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Smart Ranked List */}
      <section className="mt-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-[-0.015em] text-white">
            Cel mai rapid acum — Calculator Traseu + Coadă
          </h2>
          <span className="shrink-0 font-mono text-[11px] text-night-muted tabular-nums">
            {rankedVenues.length} locații
          </span>
        </div>

        <div className="space-y-3">
          {rankedVenues.map((item) => (
            <VenueRankingCard
              key={item.venue.id}
              item={item}
              selected={selectedVenueId === item.venue.id}
              locked={lockedVenueId === item.venue.id}
              windowContext={windowContext}
              onSelect={(id) => setSelectedVenueId(id)}
              onLockRoute={handleLockRoute}
            />
          ))}
        </div>
      </section>
    </motion.div>
  );
}
