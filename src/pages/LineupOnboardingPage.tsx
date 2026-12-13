import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, X } from 'lucide-react';
import {
  MOCK_LINEUP,
  STAGE_FILTERS,
  type ArtistSet,
  type StageFilter,
} from '@/data/mockLineup';
import {
  findOverlappingIds,
  formatArtistCountRo,
  getHourBucketLabel,
  type FreeWindow,
} from '@/lib/schedule';
import {
  initOrRestoreClientSession,
  loadSessionNumber,
  loadSessionSelectedArtistIds,
  saveSessionNumber,
  saveSessionSelectedArtistIds,
} from '@/lib/clientSession';
import { useLiveVenues } from '@/hooks/useLiveVenues';
import type { ActiveWindowContext } from '@/utils/routeCalculator';
import { ArtistCard } from '@/components/ArtistCard';
import { MyScheduleView } from '@/components/MyScheduleView';
import {
  ClientPassesAndAlerts,
  MyPassesButton,
} from '@/components/ClientPassesAndAlerts';
import {
  BrandLogo,
  BubbleText,
  FlipNumber,
  LaneDivider,
  LogoSticker,
  RoadProgress,
  RoadWipe,
} from '@/components/brand/Brand';
import { PaperTicker, ScrollRoadArrow } from '@/components/brand/PaperEffects';
import { IconClock, IconUsers } from '@/components/brand/RoadIcons';
import { STAGE_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

const MapExplorerView = lazy(() =>
  import('@/pages/MapExplorerView').then((m) => ({ default: m.MapExplorerView })),
);

const VALID_ARTIST_IDS = new Set(MOCK_LINEUP.map((a) => a.id));
const GROUP_SIZE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const BUFFER_OPTIONS = [5, 10, 15, 20, 30] as const;

function MapLoading() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-5 text-center">
      <motion.div
        animate={{ scale: [1, 1.04, 1], rotate: [0, -1.5, 0] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <BrandLogo width={200} />
      </motion.div>
      <div className="asphalt-band relative h-4 w-44 overflow-hidden rounded-full border-2 border-ink shadow-[0_0_0_3px_var(--color-paper)]">
        <div className="lane-line-light anim-lane-scroll-x absolute top-1/2 right-2 left-2 -translate-y-1/2" />
      </div>
      <p className="font-mono text-[13px] font-bold tracking-[0.08em] text-ink-2 uppercase">
        Despăturim harta 3D…
      </p>
    </div>
  );
}

export function LineupOnboardingPage() {
  const motionKit = useBrandMotion();
  const lineupRoadRef = useRef<HTMLElement | null>(null);

  // Strictly isolated per-tab sessionStorage clientId (?fresh=1 mints fresh id & strips query param)
  const [session] = useState(initOrRestoreClientSession);
  const clientId = session.clientId;

  const {
    venues,
    myRoutes,
    mySlotBookings,
    myStandbyRequests,
    myOffers,
    lockedSwapSlotIds,
  } = useLiveVenues({ role: 'client', clientId });

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    session.isFreshScan ? [] : loadSessionSelectedArtistIds(VALID_ARTIST_IDS),
  );
  const [groupSize, setGroupSize] = useState<number>(() =>
    session.isFreshScan ? 2 : loadSessionNumber('groupSize', 2, 1, 8),
  );
  const [concertBufferMinutes, setConcertBufferMinutes] = useState<number>(() =>
    session.isFreshScan ? 15 : loadSessionNumber('bufferMin', 15, 5, 30),
  );
  const [activeStage, setActiveStage] = useState<StageFilter>('Toate scenele');
  const [step, setStep] = useState<'select' | 'schedule' | 'map'>('select');
  const [activeWindow, setActiveWindow] = useState<ActiveWindowContext | null>(null);
  const [focusedMapVenueId, setFocusedMapVenueId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passesDrawerOpen, setPassesDrawerOpen] = useState(false);

  useEffect(() => {
    saveSessionSelectedArtistIds(selectedIds);
  }, [selectedIds]);

  useEffect(() => {
    saveSessionNumber('groupSize', groupSize);
  }, [groupSize]);

  useEffect(() => {
    saveSessionNumber('bufferMin', concertBufferMinutes);
  }, [concertBufferMinutes]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedArtists = useMemo<ArtistSet[]>(
    () => MOCK_LINEUP.filter((a) => selectedIdSet.has(a.id)),
    [selectedIdSet],
  );

  const overlappingIds = useMemo(
    () => findOverlappingIds(selectedArtists),
    [selectedArtists],
  );

  const filteredLineup = useMemo(
    () =>
      activeStage === 'Toate scenele'
        ? MOCK_LINEUP
        : MOCK_LINEUP.filter((a) => a.stage === activeStage),
    [activeStage],
  );

  const groupedByHour = useMemo(() => {
    const groups: Array<{ hourKey: number; label: string; sets: ArtistSet[] }> = [];

    for (const set of filteredLineup) {
      const hourKey = Math.floor(set.startMinutes / 60);
      const existing = groups[groups.length - 1];
      if (existing && existing.hourKey === hourKey) {
        existing.sets.push(set);
      } else {
        groups.push({
          hourKey,
          label: getHourBucketLabel(set.startMinutes),
          sets: [set],
        });
      }
    }

    return groups;
  }, [filteredLineup]);

  const totalPassCount = useMemo(
    () =>
      myRoutes.filter((r) => r.status === 'ACTIVE').length +
      mySlotBookings.filter((b) => b.status === 'ACTIVE' || b.status === 'CHECKED_IN').length +
      myStandbyRequests.filter((s) => s.status === 'WAITING' || s.status === 'OFFERED').length,
    [myRoutes, mySlotBookings, myStandbyRequests],
  );

  const hasPendingOffer = useMemo(
    () => myOffers.some((o) => o.status === 'PENDING'),
    [myOffers],
  );

  const toggleArtist = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const openSchedule = () => {
    if (selectedArtists.length === 0) return;
    setStep('schedule');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backToSelector = () => {
    setStep('select');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openMapFromWindow = (win: FreeWindow) => {
    setFocusedMapVenueId(null);
    setActiveWindow({
      id: win.id,
      startHHMM: win.startHHMM,
      endHHMM: win.endHHMM,
      targetArrivalHHMM: win.targetArrivalHHMM,
      startMinutes: win.startMinutes,
      targetArrivalMinutes: win.endMinutes - win.bufferMinutes,
      rawGapMinutes: win.rawGapMinutes,
      usableBudgetMinutes: win.usableBudgetMinutes,
      bufferMinutes: win.bufferMinutes,
      directStageWalkMinutes: win.directStageWalkMinutes,
      netFreeAfterWalkMinutes: win.netFreeAfterWalkMinutes,
      isShortPromenadeGap: win.isShortPromenadeGap,
      fromStage: win.fromStage,
      toStage: win.toStage,
      fromArtist: win.fromArtist,
      toArtist: win.toArtist,
    });
    setStep('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openMapFreely = () => {
    setFocusedMapVenueId(null);
    setActiveWindow(null);
    setStep('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const focusVenueOnMap = (venueId: string) => {
    setFocusedMapVenueId(venueId);
    setStep('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backToSchedule = () => {
    setStep(selectedArtists.length > 0 ? 'schedule' : 'select');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const stepIndex = step === 'select' ? 0 : step === 'schedule' ? 1 : 2;
  const hasPicks = selectedArtists.length > 0;

  return (
    <div className="min-h-dvh overflow-x-clip text-ink">
      <RoadWipe trigger={step} />

      {/* Top printed festival paper wristband strip */}
      <PaperTicker />

      {/* Desktop halftone road margins framing the phone-width zine sheet */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 left-[max(2rem,calc(50%-28rem))] hidden w-12 lg:block">
        <div className="road-spine absolute inset-0 opacity-85" />
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 right-[max(2rem,calc(50%-28rem))] hidden w-12 lg:block">
        <div className="road-spine absolute inset-0 opacity-85" />
      </div>

      <main className="relative mx-auto w-full max-w-md min-h-dvh overflow-x-clip px-4 md:max-w-lg">
        {/* Persistent brand header */}
        <header className="pt-[max(0.85rem,env(safe-area-inset-top))] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <LogoSticker width={132} className="h-auto w-[104px] sm:w-[132px]" />

            <div className="flex items-center gap-2">
              <MyPassesButton
                totalCount={totalPassCount}
                hasPendingOffer={hasPendingOffer}
                onClick={() => setPassesDrawerOpen(true)}
              />

              <button
                type="button"
                id="trip-settings-btn"
                onClick={() => setSettingsOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={settingsOpen}
                className="sticker inline-flex min-h-[44px] shrink-0 items-center gap-1 bg-paper px-2.5 text-[12px] font-bold whitespace-nowrap text-ink transition-transform active:scale-95 cursor-pointer sm:gap-1.5 sm:px-3 sm:text-[13px] sm:rotate-[1.5deg] sm:hover:-rotate-1"
              >
                <IconUsers size={15} className="text-ultramarine" />
                <span id="selected-group-size-readout" className="font-mono tabular-nums">
                  {groupSize === 1 ? '1 (eu)' : `${groupSize} pers.`}
                </span>
                <span aria-hidden="true" className="text-ink-3">·</span>
                <IconClock size={15} className="text-pink-deep" />
                <span id="selected-buffer-readout" className="font-mono tabular-nums">
                  {concertBufferMinutes}m
                </span>
              </button>
            </div>
          </div>

          <div className="mt-4">
            <RoadProgress
              current={stepIndex}
              steps={[
                { id: 'lineup', label: 'Lineup', enabled: true, onSelect: backToSelector },
                { id: 'program', label: 'Program', enabled: hasPicks, onSelect: openSchedule },
                { id: 'harta', label: 'Hartă', enabled: true, onSelect: openMapFreely },
              ]}
            />
          </div>
        </header>

        {/* Global real-time targeted alerts (Smart Reroute + Smart Swap) & Biletele Mele drawer */}
        <ClientPassesAndAlerts
          clientId={clientId}
          venues={venues}
          myRoutes={myRoutes}
          mySlotBookings={mySlotBookings}
          myStandbyRequests={myStandbyRequests}
          myOffers={myOffers}
          lockedSwapSlotIds={lockedSwapSlotIds}
          drawerOpen={passesDrawerOpen}
          onOpenDrawer={() => setPassesDrawerOpen(true)}
          onCloseDrawer={() => setPassesDrawerOpen(false)}
          onFocusVenueOnMap={focusVenueOnMap}
        />

        <>
          {step === 'map' ? (
            <Suspense key="map-explorer-view" fallback={<MapLoading />}>
              <MapExplorerView
                clientId={clientId}
                windowContext={activeWindow}
                selectedArtists={selectedArtists}
                groupSize={groupSize}
                concertBufferMinutes={concertBufferMinutes}
                initialFocusVenueId={focusedMapVenueId}
                onOpenMyPasses={() => setPassesDrawerOpen(true)}
                onBack={backToSchedule}
              />
            </Suspense>
          ) : step === 'schedule' ? (
            <MyScheduleView
              key="schedule-view"
              selectedArtists={selectedArtists}
              groupSize={groupSize}
              concertBufferMinutes={concertBufferMinutes}
              onBack={backToSelector}
              onOpenSettings={() => setSettingsOpen(true)}
              onExploreMapNow={openMapFreely}
              onFillFreeWindow={openMapFromWindow}
            />
          ) : (
            <motion.div
              key="selector-view"
              initial={false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="pb-36"
            >
              {/* Headline */}
              <section className="pt-3 pb-4">
                <BubbleText
                  as="h1"
                  animate
                  delay={0.12}
                  stagger={0.024}
                  className="text-[40px] leading-[1.04] sm:text-[46px]"
                >
                  La ce artiști vrei să ajungi azi?
                </BubbleText>
                <p className="mt-3 max-w-[36ch] text-[16px] leading-relaxed font-medium text-ink-2">
                  Ștampilează-ți biletele pe drum (16:00 – 03:00). Concertele rămân
                  intacte, iar noi găsim pauzele fără coadă dintre ele.
                </p>
              </section>

              {/* Stage filter tabs styled as printed paper road dividers */}
              <div className="sticky top-0 z-20 -mx-4 border-y-2 border-ink/15 bg-paper-bg/95 px-4 py-2.5 backdrop-blur-[2px]">
                <div
                  role="tablist"
                  aria-label="Filtrează după scenă"
                  className="no-scrollbar -my-1.5 flex items-center gap-2 overflow-x-auto py-1.5 pl-0.5"
                >
                  {STAGE_FILTERS.map((stage) => {
                    const isActive = activeStage === stage;
                    const selectedOnStage =
                      stage === 'Toate scenele'
                        ? selectedArtists.length
                        : selectedArtists.filter((a) => a.stage === stage).length;
                    const signTone =
                      stage === 'Toate scenele' ? 'ink' : STAGE_BRAND[stage].tone;

                    return (
                      <button
                        key={stage}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        id={`stage-filter-${stage.toLowerCase().replace(/\s+/g, '-')}`}
                        onClick={() => setActiveStage(stage)}
                        className={cn(
                          'road-sign inline-flex min-h-[44px] shrink-0 items-center gap-2 px-3.5 text-[13px] font-extrabold tracking-[0.04em] uppercase transition-transform cursor-pointer active:scale-95',
                          isActive
                            ? `sign-${signTone} -translate-y-0.5`
                            : 'sign-paper hover:bg-white',
                        )}
                      >
                        <span>{stage === 'Toate scenele' ? 'Toate' : stage}</span>
                        {selectedOnStage > 0 ? (
                          <span
                            className={cn(
                              'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 font-mono text-[11px] font-bold tabular-nums',
                              isActive
                                ? signTone === 'blue' || signTone === 'ink'
                                  ? 'bg-paper text-ink'
                                  : 'bg-ink text-paper'
                                : 'bg-pink text-ink ring-[1.5px] ring-ink',
                            )}
                          >
                            {selectedOnStage}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lineup road with scroll-driven green arrow */}
              <section
                ref={lineupRoadRef}
                aria-label="Program concerte 16:00 – 03:00"
                className="relative mt-5"
              >
                <div
                  aria-hidden="true"
                  className="road-spine absolute top-0 bottom-0 left-[6px] w-7 rounded-[5px]"
                >
                  <ScrollRoadArrow containerRef={lineupRoadRef} />
                </div>
                <div className="space-y-6 pl-[58px]">
                  {groupedByHour.map((group) => (
                    <div key={group.hourKey} className="space-y-5">
                      <LaneDivider label={group.label} />
                      <div className="space-y-5">
                        {group.sets.map((artist) => (
                          <ArtistCard
                            key={artist.id}
                            artist={artist}
                            selected={selectedIdSet.has(artist.id)}
                            hasConflict={overlappingIds.has(artist.id)}
                            onToggle={toggleArtist}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Bottom pinned cardstock dock */}
              <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30">
                <div className="mx-auto w-full max-w-md px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] md:max-w-lg">
                  <div className="pointer-events-auto sticker flex items-center justify-between gap-3 bg-paper p-2.5 pl-4 text-ink">
                    <div className="min-w-0">
                      <p
                        id="selected-artists-count"
                        className="text-[15px] leading-tight font-extrabold text-ink"
                      >
                        {selectedArtists.length === 0 ? (
                          '0 artiști aleși'
                        ) : (
                          <>
                            <FlipNumber value={selectedArtists.length} className="text-ultramarine" />{' '}
                            {formatArtistCountRo(selectedArtists.length).replace(/^\d+\s*/, '')}
                          </>
                        )}
                      </p>
                      <p className="font-mono text-[12px] leading-snug font-semibold text-ink-2 tabular-nums">
                        {selectedArtists.length === 0
                          ? `${groupSize} pers · buffer ${concertBufferMinutes}m`
                          : overlappingIds.size > 0
                            ? 'Include suprapuneri'
                            : `${groupSize} pers · buffer ${concertBufferMinutes}m`}
                      </p>
                    </div>

                    <button
                      type="button"
                      id="view-my-schedule-btn"
                      disabled={!hasPicks}
                      onClick={openSchedule}
                      className={cn(
                        'road-sign inline-flex min-h-[50px] shrink-0 items-center justify-center gap-2 px-4 text-[14px] font-extrabold transition-transform',
                        hasPicks
                          ? 'sign-green hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer'
                          : 'sign-paper cursor-not-allowed opacity-55',
                      )}
                    >
                      <span>Vezi programul meu</span>
                      <ArrowRight className="h-5 w-5" strokeWidth={3} />
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </>
      </main>

      {/* Folded festival pocket-guide bottom sheet */}
      <AnimatePresence>
        {settingsOpen ? (
          <motion.div
            key="settings-sheet"
            className="fixed inset-0 z-[60] flex items-end justify-center overflow-hidden overscroll-contain"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <button
              type="button"
              aria-label="Închide setările"
              className="absolute inset-0 touch-none bg-ink/45 backdrop-blur-[1px] cursor-default"
              onClick={() => setSettingsOpen(false)}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="trip-settings-title"
              className="relative max-h-[88dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[24px] bg-paper p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink ring-2 ring-ink shadow-[0_-4px_0_0_var(--color-paper),0_-14px_30px_rgb(20_20_20/0.26)] md:mb-6 md:rounded-[18px]"
              initial={motionKit.reduced ? { opacity: 0 } : { y: '100%' }}
              animate={motionKit.reduced ? { opacity: 1 } : { y: 0 }}
              exit={motionKit.reduced ? { opacity: 0 } : { y: '100%' }}
              transition={motionKit.glide}
            >
              {/* Pocket-guide fold tab */}
              <div aria-hidden="true" className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-ink/20" />

              <div className="flex items-start justify-between gap-3">
                <h2 id="trip-settings-title" className="font-display text-[28px] leading-none text-ink">
                  Setările drumului
                </h2>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Închide"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-paper-bg text-ink hover:bg-pink cursor-pointer active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={3} />
                </button>
              </div>

              <div className="mt-5">
                <p className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
                  <IconUsers size={18} className="text-ultramarine" />
                  Câți sunteți în grup?
                </p>
                <div className="mt-2.5 grid grid-cols-4 gap-2">
                  {GROUP_SIZE_OPTIONS.map((size) => {
                    const active = groupSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        id={`group-size-btn-${size}`}
                        aria-pressed={active}
                        onClick={() => setGroupSize(size)}
                        className={cn(
                          'min-h-[48px] rounded-[12px] border-2 font-mono text-[15px] font-bold tabular-nums transition-transform active:scale-95 cursor-pointer',
                          active
                            ? 'border-ink bg-pink text-ink shadow-[0_0_0_2px_var(--color-ultramarine)]'
                            : 'border-ink/25 bg-paper-bg text-ink hover:border-ink hover:bg-white',
                        )}
                      >
                        {size === 1 ? '1 (eu)' : size}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5">
                <p className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
                  <IconClock size={18} className="text-pink-deep" />
                  Cu cât timp înainte vrei să fii la scenă?
                </p>
                <div className="mt-2.5 grid grid-cols-5 gap-2">
                  {BUFFER_OPTIONS.map((buf) => {
                    const active = concertBufferMinutes === buf;
                    return (
                      <button
                        key={buf}
                        type="button"
                        id={`buffer-btn-${buf}`}
                        aria-pressed={active}
                        onClick={() => setConcertBufferMinutes(buf)}
                        className={cn(
                          'min-h-[48px] rounded-[12px] border-2 font-mono text-[15px] font-bold tabular-nums transition-transform active:scale-95 cursor-pointer',
                          active
                            ? 'border-ink bg-arrow text-ink shadow-[0_0_0_2px_var(--color-ink)]'
                            : 'border-ink/25 bg-paper-bg text-ink hover:border-ink hover:bg-white',
                        )}
                      >
                        {buf}m
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="road-sign sign-green mt-6 inline-flex min-h-[52px] w-full items-center justify-center gap-2 text-[15px] font-extrabold cursor-pointer active:scale-[0.98]"
              >
                Gata, la drum
                <ArrowRight className="h-5 w-5" strokeWidth={3} />
              </button>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
