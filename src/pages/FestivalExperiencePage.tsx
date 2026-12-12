import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  FerrisWheel,
  Footprints,
  MapPin,
  Music,
  Send,
  ShieldAlert,
  Sparkles,
  Ticket,
  Utensils,
  Video,
} from 'lucide-react';
import { FluidBottomSheet, type SheetSnap } from '@/components/fan/FluidBottomSheet';
import { LiveOfferIsland } from '@/components/fan/LiveOfferIsland';
import { WalletPassModal } from '@/components/fan/WalletPassModal';
import { FestivalMap3D, type ActiveRoutePreview } from '@/components/map/FestivalMap3D';
import { formatHHMM, parseHHMM } from '@/data/festivalMapGeo';
import { parseRomanianItineraryFallback } from '@/engine/romanianParser';
import {
  evaluateAllOptionsForGroup,
  getEffectiveGroupDeparture,
  getEffectiveNextShowTarget,
} from '@/engine/routingSolver';
import { useFestival } from '@/store/festivalStore';
import type { EvaluatedOption, FanGroup, ZoneCategory } from '@/types/festival';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

function CategoryIcon({ category }: { category: EvaluatedOption['category'] }) {
  if (category === 'booth') return <Video className="h-4 w-4" strokeWidth={1.85} />;
  if (category === 'restaurant') return <Utensils className="h-4 w-4" strokeWidth={1.85} />;
  return <FerrisWheel className="h-4 w-4" strokeWidth={1.85} />;
}

export function FestivalExperiencePage() {
  const {
    state,
    deviceGroup,
    setTotemLocation,
    updateGroupPlan,
    bookOption,
    joinStandby,
    cancelBooking,
    respondOffer,
  } = useFestival();

  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const [totemPickerOpen, setTotemPickerOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState<string | null>(null);

  const [aiInput, setAiInput] = useState('');
  const [aiExtracting, setAiExtracting] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);

  const currentZone =
    state.zones.find((z) => z.id === deviceGroup.currentZoneId) ?? state.zones[0];
  const currentStageShow = state.shows.find((s) => s.stageZoneId === currentZone.id);

  // Evaluate all festival activities/restaurants for THIS visitor's window
  const allEvaluated = useMemo(
    () => evaluateAllOptionsForGroup(state, deviceGroup),
    [deviceGroup, state],
  );

  const fittingOptions = allEvaluated.filter(
    (o) =>
      o.availability === 'bookable-now' || o.availability === 'timing-fits-but-full',
  );
  const incompatibleOptions = allEvaluated.filter(
    (o) => o.availability === 'incompatible',
  );

  const selectedOption = useMemo(
    () => allEvaluated.find((o) => o.id === selectedOptionId),
    [allEvaluated, selectedOptionId],
  );

  const activeBooking = useMemo(
    () =>
      state.bookings.find(
        (b) => b.groupId === deviceGroup.id && b.status !== 'cancelled',
      ),
    [deviceGroup.id, state.bookings],
  );

  const activeStandby = useMemo(
    () =>
      state.standbyRequests.filter(
        (r) =>
          r.groupId === deviceGroup.id &&
          (r.status === 'waiting' || r.status === 'offered'),
      ),
    [deviceGroup.id, state.standbyRequests],
  );

  const pendingOffer = useMemo(
    () =>
      state.offers.find(
        (o) =>
          o.status === 'pending' &&
          (o.standbyGroupId === deviceGroup.id || o.moverGroupId === deviceGroup.id),
      ),
    [deviceGroup.id, state.offers],
  );

  const latestResolvedOffer = useMemo(() => {
    const resolved = state.offers.find(
      (o) =>
        o.status !== 'pending' &&
        (o.standbyGroupId === deviceGroup.id || o.moverGroupId === deviceGroup.id),
    );
    if (!resolved) return undefined;
    const key = `${resolved.id}:${resolved.status}`;
    return dismissedNoticeKey === key ? undefined : resolved;
  }, [deviceGroup.id, dismissedNoticeKey, state.offers]);

  // Auto-pop Wallet when a swap completes and issues a brand-new pass!
  useEffect(() => {
    if (latestResolvedOffer?.status === 'completed' && activeBooking) {
      setWalletOpen(true);
    }
  }, [activeBooking, latestResolvedOffer?.id, latestResolvedOffer?.status]);

  const nextTarget = useMemo(
    () => getEffectiveNextShowTarget(state, deviceGroup),
    [deviceGroup, state],
  );

  const routePreview: ActiveRoutePreview | undefined = useMemo(() => {
    const focusOpt =
      selectedOption ??
      (activeBooking
        ? fittingOptions.find((o) => o.venueId === activeBooking.venueId)
        : fittingOptions[0]);
    if (!focusOpt) return undefined;
    const venue = state.venues.find((v) => v.id === focusOpt.venueId);
    if (!venue) return undefined;
    return {
      fromZoneId: deviceGroup.currentZoneId,
      viaZoneId: venue.zoneId,
      toZoneId: nextTarget?.show.stageZoneId,
    };
  }, [
    activeBooking,
    deviceGroup.currentZoneId,
    fittingOptions,
    nextTarget,
    selectedOption,
    state.venues,
  ]);

  const selectedMapZoneId = useMemo(() => {
    if (!selectedOption) return undefined;
    return state.venues.find((v) => v.id === selectedOption.venueId)?.zoneId;
  }, [selectedOption, state.venues]);

  const handleNaturalSearch = async (ev: FormEvent) => {
    ev.preventDefault();
    const prompt = aiInput.trim();
    if (!prompt) return;

    setAiExtracting(true);
    const localIntent = parseRomanianItineraryFallback(prompt, state);
    let merged = localIntent;

    try {
      const res = await fetch('/api/parse-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          zones: state.zones.map((z) => ({
            id: z.id,
            name: z.name,
            shortName: z.shortName,
          })),
          shows: state.shows.map((s) => ({
            id: s.id,
            artist: s.artist,
            stageZoneId: s.stageZoneId,
            startHHMM: formatHHMM(s.startMinutes + s.delayMinutes),
            endHHMM: formatHHMM(s.endMinutes + s.delayMinutes),
          })),
          venues: state.venues.map((v) => ({
            id: v.id,
            name: v.name,
            category: v.category,
          })),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          intent?: {
            groupSize?: number | null;
            currentZoneId?: string | null;
            stayUntilShowEnd?: boolean | null;
            freeFromHHMM?: string | null;
            nextShowId?: string | null;
            arrivalBufferMinutes?: number | null;
            preferredCategory?: FanGroup['preferredCategory'] | null;
            extractedSummary?: string | null;
          };
        };
        if (data.ok && data.intent) {
          const ai = data.intent;
          merged = {
            ...localIntent,
            groupSize: ai.groupSize ?? localIntent.groupSize,
            currentZoneId:
              ai.currentZoneId && state.zones.some((z) => z.id === ai.currentZoneId)
                ? ai.currentZoneId
                : localIntent.currentZoneId,
            stayUntilShowEnd: ai.stayUntilShowEnd ?? localIntent.stayUntilShowEnd,
            freeFromMinutes: ai.freeFromHHMM
              ? parseHHMM(ai.freeFromHHMM)
              : localIntent.freeFromMinutes,
            nextShowId:
              ai.nextShowId && state.shows.some((s) => s.id === ai.nextShowId)
                ? ai.nextShowId
                : localIntent.nextShowId,
            arrivalBufferMinutes:
              ai.arrivalBufferMinutes ?? localIntent.arrivalBufferMinutes,
            preferredCategory: ai.preferredCategory ?? localIntent.preferredCategory,
            extractedSummary: ai.extractedSummary || localIntent.extractedSummary,
          };
        }
      }
    } catch {
      // Instant local extraction already succeeded
    }

    const nextZone = merged.currentZoneId ?? deviceGroup.currentZoneId;
    const stageShow = merged.stayUntilShowEnd
      ? state.shows.find((s) => s.stageZoneId === nextZone)
      : undefined;

    updateGroupPlan({
      ...deviceGroup,
      size: merged.groupSize ?? deviceGroup.size,
      currentZoneId: nextZone,
      stayUntilShowId: stageShow?.id,
      freeFromMinutes: stageShow
        ? stageShow.endMinutes + stageShow.delayMinutes
        : (merged.freeFromMinutes ?? deviceGroup.freeFromMinutes),
      nextShowId:
        merged.nextShowId !== undefined ? merged.nextShowId : deviceGroup.nextShowId,
      arrivalBufferMinutes:
        merged.arrivalBufferMinutes ?? deviceGroup.arrivalBufferMinutes,
      preferredCategory: merged.preferredCategory ?? deviceGroup.preferredCategory,
    });

    setAiFeedback(merged.extractedSummary);
    setAiExtracting(false);
    setSheetSnap('expanded');
  };

  const departureMin = getEffectiveGroupDeparture(state, deviceGroup);
  const totemZones = state.zones.filter(
    (z) => z.category === 'stage' || z.category === 'hub',
  );

  const categoryPills: Array<{
    id: FanGroup['preferredCategory'];
    label: string;
    mapCat: 'all' | ZoneCategory;
  }> = [
    { id: 'all', label: 'Pentru voi', mapCat: 'all' },
    { id: 'booth', label: 'Activări & Video', mapCat: 'booth' },
    { id: 'restaurant', label: 'Food & Drinks', mapCat: 'restaurant' },
    { id: 'attraction', label: 'Rides & Dome', mapCat: 'attraction' },
  ];

  const activeMapCategory =
    categoryPills.find((c) => c.id === deviceGroup.preferredCategory)?.mapCat ?? 'all';

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-night-bg text-night-ink select-none">
      {/* 1. FULL-SCREEN 3D NIGHT FESTIVAL MAP */}
      <FestivalMap3D
        state={state}
        theme="night"
        fullScreen
        currentGroupZoneId={deviceGroup.currentZoneId}
        selectedZoneId={selectedMapZoneId}
        categoryFilter={activeMapCategory}
        routePreview={routePreview}
        onSelectZone={(zoneId) => {
          const venueAtZone = state.venues.find((v) => v.zoneId === zoneId);
          if (venueAtZone) {
            const matching = allEvaluated.find((o) => o.venueId === venueAtZone.id);
            if (matching) {
              setSelectedOptionId(matching.id);
              setSheetSnap('half');
            }
          }
        }}
      />

      {/* 2. TOP SAFE-AREA FLOATING TOTEM PILL & APPLE WALLET TICKET TRIGGER */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-2 px-3 pt-3 sm:px-4">
        {/* Scanned Totem Beacon Pill */}
        <div className="pointer-events-auto relative">
          <button
            type="button"
            onClick={() => setTotemPickerOpen((v) => !v)}
            className="night-pill flex min-h-[42px] items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-left shadow-xl transition-transform active:scale-95 cursor-pointer"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-night-cobalt opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-night-cobalt" />
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1 text-xs font-semibold text-white">
                <span>{currentZone.shortName}</span>
                <ChevronDown className="h-3.5 w-3.5 text-night-secondary" strokeWidth={2} />
              </div>
              <p className="font-mono text-[10px] tabular-nums text-night-secondary">
                {formatHHMM(state.clockMinutes)}
                {currentStageShow
                  ? ` · ${currentStageShow.artist.split(' ')[0]} până la ${formatHHMM(
                      currentStageShow.endMinutes + currentStageShow.delayMinutes,
                    )}`
                  : ' · Totem activ'}
              </p>
            </div>
          </button>

          <AnimatePresence>
            {totemPickerOpen ? (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={SPRING}
                className="night-glass absolute top-12 left-0 z-40 w-60 rounded-2xl border p-1.5 shadow-2xl"
              >
                <p className="px-2.5 py-1.5 text-[11px] font-medium text-night-secondary">
                  La ce totem ești acum?
                </p>
                {totemZones.map((zone) => {
                  const active = zone.id === deviceGroup.currentZoneId;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => {
                        setTotemLocation(zone.id);
                        setTotemPickerOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium cursor-pointer transition-colors',
                        active
                          ? 'bg-night-cobalt text-white'
                          : 'text-slate-200 hover:bg-white/10',
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5" strokeWidth={1.85} />
                        {zone.shortName}
                      </span>
                      {active ? <span className="font-mono text-[10px]">Aici</span> : null}
                    </button>
                  );
                })}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Right Apple Wallet Pass / Standby Pill */}
        <button
          type="button"
          onClick={() => setWalletOpen(true)}
          className={cn(
            'pointer-events-auto night-pill flex min-h-[42px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-xl transition-transform active:scale-95 cursor-pointer',
            activeBooking
              ? 'border-emerald-400/40 text-white'
              : activeStandby.length > 0
                ? 'border-amber-400/40 text-amber-200'
                : 'text-slate-200',
          )}
        >
          <Ticket
            className={cn(
              'h-4 w-4',
              activeBooking
                ? 'text-night-emerald'
                : activeStandby.length > 0
                  ? 'text-night-amber'
                  : 'text-night-cobalt',
            )}
            strokeWidth={1.9}
          />
          {activeBooking ? (
            <span className="font-mono tabular-nums">
              Pass · {formatHHMM(activeBooking.startMinutes)}
            </span>
          ) : activeStandby.length > 0 ? (
            <span>Standby ({deviceGroup.size})</span>
          ) : (
            <span>Pass</span>
          )}
        </button>
      </header>

      {/* 3. iOS DYNAMIC ISLAND SWAP / STANDBY NOTIFICATION */}
      <LiveOfferIsland
        group={deviceGroup}
        pendingOffer={pendingOffer}
        recentNotice={latestResolvedOffer}
        onAccept={(offerId, party) => respondOffer(offerId, party, true)}
        onDecline={(offerId, party) => respondOffer(offerId, party, false)}
        onDismissNotice={() => {
          if (latestResolvedOffer) {
            setDismissedNoticeKey(
              `${latestResolvedOffer.id}:${latestResolvedOffer.status}`,
            );
          }
        }}
        onOpenWallet={() => setWalletOpen(true)}
      />

      {/* 4. FLUID DRAGGABLE iOS BOTTOM SHEET */}
      <FluidBottomSheet
        snap={sheetSnap}
        onSnapChange={setSheetSnap}
        header={
          <div className="flex flex-col gap-2.5">
            {/* Conversational Spotlight Bar */}
            <form onSubmit={handleNaturalSearch} className="relative flex items-center">
              <Sparkles
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-night-cobalt"
                strokeWidth={1.9}
              />
              <input
                value={aiInput}
                onFocus={() => {
                  if (sheetSnap === 'peek') setSheetSnap('half');
                }}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Ex: suntem 4, stăm până la final și vrem la video booth..."
                className="h-11 w-full rounded-2xl border border-white/12 bg-white/[0.06] pr-10 pl-10 text-[13px] text-white placeholder:text-night-muted focus:border-night-cobalt focus:bg-white/[0.09] focus:outline-none"
              />
              {aiInput.trim() ? (
                <button
                  type="submit"
                  disabled={aiExtracting}
                  aria-label="Caută în fereastra ta"
                  className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-xl bg-night-cobalt text-white active:scale-95 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              ) : null}
            </form>

            {aiFeedback ? (
              <p className="px-1 text-[11px] text-blue-300">{aiFeedback}</p>
            ) : null}

            {/* Horizontal Category Filter Pills */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {categoryPills.map((cat) => {
                const active = deviceGroup.preferredCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      updateGroupPlan({ ...deviceGroup, preferredCategory: cat.id })
                    }
                    className={cn(
                      'relative shrink-0 rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                      active ? 'text-white' : 'text-night-secondary hover:text-white',
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="consumer-cat-pill"
                        transition={SPRING}
                        className="absolute inset-0 rounded-full bg-night-cobalt"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-full bg-white/[0.06]" />
                    )}
                    <span className="relative z-10">{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-4 pt-2 select-text">
          {/* Tactile Squad Size & Departure Window Strip */}
          <div className="night-card flex flex-col gap-3 rounded-2xl p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-night-secondary">Gașca:</span>
                {[2, 3, 4, 5, 6].map((n) => {
                  const active = deviceGroup.size === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateGroupPlan({ ...deviceGroup, size: n })}
                      className={cn(
                        'h-8 w-8 rounded-xl font-mono text-xs font-semibold tabular-nums transition-transform active:scale-95 cursor-pointer',
                        active
                          ? 'bg-white text-[#0A0D14] shadow-sm'
                          : 'bg-white/[0.06] text-slate-300 hover:bg-white/12',
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>

              {/* Departure Choice: Now vs After Current Stage Show */}
              {currentStageShow ? (
                <div className="flex items-center rounded-xl bg-white/[0.05] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      updateGroupPlan({
                        ...deviceGroup,
                        stayUntilShowId: undefined,
                        freeFromMinutes: state.clockMinutes,
                      })
                    }
                    className={cn(
                      'rounded-lg px-2.5 py-1 font-medium cursor-pointer',
                      !deviceGroup.stayUntilShowId
                        ? 'bg-white/15 text-white'
                        : 'text-night-secondary',
                    )}
                  >
                    Acum ({formatHHMM(state.clockMinutes)})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateGroupPlan({
                        ...deviceGroup,
                        stayUntilShowId: currentStageShow.id,
                        freeFromMinutes:
                          currentStageShow.endMinutes + currentStageShow.delayMinutes,
                      })
                    }
                    className={cn(
                      'rounded-lg px-2.5 py-1 font-medium cursor-pointer',
                      deviceGroup.stayUntilShowId
                        ? 'bg-white/15 text-white'
                        : 'text-night-secondary',
                    )}
                  >
                    După show ({formatHHMM(currentStageShow.endMinutes + currentStageShow.delayMinutes)})
                  </button>
                </div>
              ) : (
                <span className="font-mono text-[11px] text-night-secondary">
                  Plecare {formatHHMM(departureMin)}
                </span>
              )}
            </div>

            {/* Must-See Next Concert Carousel */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-medium text-night-secondary">
                  <Music className="h-3 w-3 text-night-amber" strokeWidth={2} />
                  Concertul pe care nu vrem să-l ratăm
                </span>
                {deviceGroup.nextShowId ? (
                  <button
                    type="button"
                    onClick={() => {
                      const nextBuf =
                        deviceGroup.arrivalBufferMinutes === 15
                          ? 25
                          : deviceGroup.arrivalBufferMinutes === 25
                            ? 10
                            : 15;
                      updateGroupPlan({ ...deviceGroup, arrivalBufferMinutes: nextBuf });
                    }}
                    className="font-mono text-blue-300 hover:underline cursor-pointer"
                  >
                    cu {deviceGroup.arrivalBufferMinutes}m înainte
                  </button>
                ) : null}
              </div>

              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
                {state.shows
                  .filter((s) => s.startMinutes + s.delayMinutes > state.clockMinutes)
                  .map((show) => {
                    const selected = deviceGroup.nextShowId === show.id;
                    const stage = state.zones.find((z) => z.id === show.stageZoneId);
                    const start = show.startMinutes + show.delayMinutes;
                    return (
                      <button
                        key={show.id}
                        type="button"
                        onClick={() =>
                          updateGroupPlan({
                            ...deviceGroup,
                            nextShowId: selected ? undefined : show.id,
                          })
                        }
                        className={cn(
                          'flex shrink-0 flex-col items-start rounded-xl border px-3 py-2 text-left transition-transform active:scale-[0.98] cursor-pointer',
                          selected
                            ? 'border-amber-400/50 bg-amber-400/12 text-white'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]',
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                            {formatHHMM(start)}
                          </span>
                          <span className="text-xs font-semibold">{show.artist}</span>
                        </div>
                        <span className="text-[10px] text-night-secondary">
                          {stage?.shortName}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          {/* Experiences List Fitting the Window */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between px-0.5">
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-white">
                Te încadrezi înainte de concert ({fittingOptions.length})
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-night-secondary">
                {deviceGroup.size} persoane împreună
              </span>
            </div>

            {fittingOptions.length === 0 ? (
              <div className="night-card rounded-2xl p-4 text-xs leading-relaxed text-night-secondary">
                Nicio activitate din filtrul ales nu vă lasă destul timp până la concert pentru{' '}
                {deviceGroup.size} persoane. Încearcă categoria „Pentru voi” sau vezi mai jos de ce
                au fost oprite.
              </div>
            ) : (
              fittingOptions.map((opt) => {
                const isSelected = selectedOption?.id === opt.id;
                const isOpenNow = opt.availability === 'bookable-now';
                const venue = state.venues.find((v) => v.id === opt.venueId);
                const alreadyWaiting = activeStandby.some(
                  (r) =>
                    r.targetVenueId === opt.venueId ||
                    (Boolean(r.pairGroup) && r.pairGroup === venue?.pairGroup),
                );

                return (
                  <motion.div
                    key={opt.id}
                    layout
                    transition={SPRING}
                    onClick={() =>
                      setSelectedOptionId(isSelected ? null : opt.id)
                    }
                    className={cn(
                      'night-card flex flex-col gap-3 rounded-2xl p-4 cursor-pointer transition-colors',
                      isSelected ? 'border-night-cobalt bg-[#192238]/95' : '',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            'mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                            isOpenNow
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/15 text-amber-300',
                          )}
                        >
                          <CategoryIcon category={opt.category} />
                        </span>
                        <div>
                          <h3 className="text-[15px] font-semibold leading-snug text-white">
                            {opt.venueName}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-night-secondary">
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Footprints className="h-3.5 w-3.5 text-blue-400" strokeWidth={1.85} />
                              {opt.walkToVenueMinutes} min de aici
                            </span>
                            {opt.queueWaitMinutes > 0 ? (
                              <span className="font-mono tabular-nums text-amber-300">
                                · {opt.queueWaitMinutes}m coadă
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                          isOpenNow
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300',
                        )}
                      >
                        {isOpenNow ? 'Liber acum' : 'Plin · Standby'}
                      </span>
                    </div>

                    {/* Route & Concert Margin Pill */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/25 px-3 py-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-300">
                        <Clock className="h-3 w-3 text-night-secondary" strokeWidth={1.85} />
                        {formatHHMM(opt.departureMinutes)} → {formatHHMM(opt.activityStartMinutes)}–
                        {formatHHMM(opt.activityEndMinutes)}
                      </span>
                      {opt.arrivalAtNextStageMinutes !== undefined && nextTarget ? (
                        <span className="font-mono font-medium tabular-nums text-emerald-300">
                          La scenă {formatHHMM(opt.arrivalAtNextStageMinutes)} (cu{' '}
                          {nextTarget.effectiveStart - opt.arrivalAtNextStageMinutes}m înainte)
                        </span>
                      ) : null}
                    </div>

                    {/* Action Button */}
                    <div className="flex items-center justify-end pt-0.5">
                      {isOpenNow ? (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            bookOption(deviceGroup.id, opt.id);
                            setWalletOpen(true);
                          }}
                          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-night-cobalt px-4 text-xs font-semibold text-white shadow-md transition-transform active:scale-[0.98] hover:bg-blue-500 cursor-pointer"
                        >
                          <Ticket className="h-4 w-4" strokeWidth={1.9} />
                          Rezervă Fast-Pass ({deviceGroup.size} pers.)
                        </button>
                      ) : alreadyWaiting ? (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setWalletOpen(true);
                          }}
                          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 text-xs font-semibold text-amber-200 cursor-pointer"
                        >
                          <Bell className="h-4 w-4" strokeWidth={1.9} />
                          În Standby · Te anunțăm instant pe ecran
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            joinStandby(deviceGroup.id, opt.venueId);
                          }}
                          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 text-xs font-semibold text-white transition-transform active:scale-[0.98] hover:bg-white/14 cursor-pointer"
                        >
                          <Bell className="h-4 w-4 text-amber-300" strokeWidth={1.9} />
                          Anunță-mă când încăpem toți {deviceGroup.size}
                        </button>
                      )}
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>

          {/* Discreet Collapsible Disclosure for Filtered-Out Unsafe Options */}
          {incompatibleOptions.length > 0 ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowUnavailable((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-xs font-medium text-night-secondary hover:text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-night-coral" strokeWidth={1.85} />
                  Oprite ca să nu întârziați ({incompatibleOptions.length})
                </span>
                <ChevronRight
                  className={cn(
                    'h-4 w-4 transition-transform duration-200',
                    showUnavailable ? 'rotate-90' : '',
                  )}
                  strokeWidth={1.85}
                />
              </button>

              <AnimatePresence>
                {showUnavailable ? (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING}
                    className="mt-1.5 flex flex-col gap-2 overflow-hidden"
                  >
                    {incompatibleOptions.map((opt) => (
                      <div
                        key={opt.id}
                        onClick={() => setSelectedOptionId(opt.id)}
                        className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-xs cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-slate-300">
                          <span className="font-medium">{opt.venueName}</span>
                          <span className="font-mono text-[10px] text-red-400">Oprit</span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-night-secondary">
                          {opt.reasons[0]}
                        </p>
                      </div>
                    ))}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          ) : null}
        </div>
      </FluidBottomSheet>

      {/* 5. APPLE WALLET NIGHT PASS SHEET */}
      <WalletPassModal
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        booking={activeBooking}
        group={deviceGroup}
        state={state}
        onToggleFlexible={(next) =>
          updateGroupPlan({ ...deviceGroup, flexibleForEarlierMove: next })
        }
        onCancelBooking={(bookingId) => cancelBooking(bookingId, deviceGroup.name)}
      />
    </div>
  );
}
