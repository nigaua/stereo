import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import {
  STAGE_FILTERS,
  type ArtistSet,
  type StageFilter,
} from '@/data/mockLineup';
import {
  FESTIVAL_ZONE_OPTIONS,
  type FestivalZoneId,
} from '@/data/mockVenues';
import type { AgentUiDirectives } from '@/core/agent/agentTools';
import type { CrewProfile } from '@/core/domain/types';
import {
  initOrRestoreCrewId,
  persistActiveCrewId,
  sendFestivalCommand,
  useFestivalStore,
} from '@/hooks/useFestivalStore';
import {
  findOverlappingIds,
  getHourBucketLabel,
  type FreeWindow,
} from '@/lib/schedule';
import type { ActiveWindowContext } from '@/utils/routeCalculator';
import { ArtistCard } from '@/components/ArtistCard';
import { MyScheduleView } from '@/components/MyScheduleView';
import {
  FanPassesHeaderButton,
  FanQuickNotificationsAndPasses,
} from '@/components/FanQuickNotificationsAndPasses';
import { FanPlannerSheet } from '@/components/FanPlannerSheet';
import {
  BrandLogo,
  BubbleText,
  LaneDivider,
  LogoSticker,
  RoadProgress,
  RoadWipe,
} from '@/components/brand/Brand';
import { PaperTicker, ScrollRoadArrow } from '@/components/brand/PaperEffects';
import { IconClock, IconPin, IconUsers } from '@/components/brand/RoadIcons';
import { STAGE_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

const MapExplorerView = lazy(() =>
  import('@/pages/MapExplorerView').then((m) => ({
    default: m.MapExplorerView,
  })),
);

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

  const [initialCrew] = useState(initOrRestoreCrewId);
  const [crewId, setCrewId] = useState<string>(initialCrew.crewId);

  const {
    snapshot,
    hydrated,
    liveClock,
    myCrew,
    myBookings,
    myFlowPasses,
    myStandbyRequests,
    myPendingEscrows,
    hasStageDelays,
  } = useFestivalStore(crewId);

  const [activeStage, setActiveStage] = useState<StageFilter>('Toate scenele');
  const [step, setStep] = useState<'select' | 'schedule' | 'map'>('select');
  const [activeWindow, setActiveWindow] = useState<ActiveWindowContext | null>(
    null,
  );
  const [focusedMapVenueId, setFocusedMapVenueId] = useState<string | null>(
    null,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passesDrawerOpen, setPassesDrawerOpen] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(false);

  // Join-by-code state inside settings sheet
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodeFeedback, setJoinCodeFeedback] = useState<string | null>(null);

  // Auto-provision this browser tab's CrewProfile on first hydration
  useEffect(() => {
    if (!hydrated) return;
    if (snapshot.crews[crewId]) return;
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      groupSize: 2,
      bufferMinutes: 15,
      originAnchorId: 'ENTRY_QR',
      claimHuman: true,
    }).catch(() => {
      // Ignore transient initial network error
    });
  }, [hydrated, snapshot.crews, crewId]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  const effectiveCrew: CrewProfile = useMemo(
    () =>
      myCrew ?? {
        id: crewId,
        joinCode: 'NIB-..',
        name: 'Grupul Meu',
        groupSize: 2,
        originAnchorId: 'ENTRY_QR',
        boundOriginSetId: null,
        manualAvailableFromMin: null,
        mustSeeSetIds: [],
        targetNextSetId: null,
        bufferMinutes: 15,
        flexibility: 'EARLIER_PREFERRED',
        chainedFlowVenueIds: [],
        controlMode: 'HUMAN_CLAIMED',
        lastHeartbeatMs: 0,
        geminiInteractionId: null,
      },
    [myCrew, crewId],
  );

  const selectedIds = effectiveCrew.mustSeeSetIds;
  const groupSize = effectiveCrew.groupSize;
  const concertBufferMinutes = effectiveCrew.bufferMinutes;

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const effectiveLineup = snapshot.effectiveLineup;

  const selectedArtists = useMemo<ArtistSet[]>(
    () => effectiveLineup.filter((a) => selectedIdSet.has(a.id)),
    [effectiveLineup, selectedIdSet],
  );

  const overlappingIds = useMemo(
    () => findOverlappingIds(selectedArtists),
    [selectedArtists],
  );

  const filteredLineup = useMemo(
    () =>
      activeStage === 'Toate scenele'
        ? effectiveLineup
        : effectiveLineup.filter((a) => a.stage === activeStage),
    [effectiveLineup, activeStage],
  );

  const groupedByHour = useMemo(() => {
    const groups: Array<{ hourKey: number; label: string; sets: typeof filteredLineup }> =
      [];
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

  const totalPassCount =
    myBookings.length + myFlowPasses.length + myStandbyRequests.length;
  const hasPendingOffer = myPendingEscrows.length > 0;

  const toggleArtist = (id: string) => {
    const nextIds = selectedIdSet.has(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      mustSeeSetIds: nextIds,
    }).catch(() => {
      // Ignore
    });
  };

  const updateGroupSize = (nextSize: number) => {
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      groupSize: nextSize,
    }).catch(() => {
      // Ignore
    });
  };

  const updateBuffer = (nextBuf: number) => {
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      bufferMinutes: nextBuf,
    }).catch(() => {
      // Ignore
    });
  };

  const updateOriginZone = (zoneId: FestivalZoneId) => {
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      originAnchorId: zoneId,
      boundOriginSetId: null,
    }).catch(() => {
      // Ignore
    });
  };

  const handleJoinByCode = async () => {
    const code = joinCodeInput.trim();
    if (!code) return;
    setJoinCodeFeedback(null);
    try {
      const res = await sendFestivalCommand({
        type: 'JOIN_CREW_BY_CODE',
        joinCode: code,
      });
      if (res.ok && res.crew) {
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeInput('');
        setJoinCodeFeedback(`Conectat la ${res.crew.name} (${res.crew.joinCode})!`);
      }
    } catch (err) {
      setJoinCodeFeedback(
        err instanceof Error ? err.message : 'Codul nu a fost găsit.',
      );
    }
  };

  const handleSwitchToCrew = async (targetCrewId: string) => {
    try {
      const res = await sendFestivalCommand({
        type: 'CLAIM_CREW',
        crewId: targetCrewId,
      });
      if (res.ok && res.crew) {
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeFeedback(`Comutat pe ${res.crew.name} (${res.crew.joinCode}).`);
      }
    } catch {
      // Ignore
    }
  };

  const handleCreateFreshCrew = async () => {
    try {
      const res = await sendFestivalCommand({
        type: 'UPSERT_CREW',
        groupSize: 2,
        bufferMinutes: 15,
        originAnchorId: 'ENTRY_QR',
        claimHuman: true,
      });
      if (res.ok && res.crew) {
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeFeedback(`Grup nou creat (${res.crew.joinCode})!`);
      }
    } catch {
      // Ignore
    }
  };

  const openSchedule = () => {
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

  const handleAgentUiDirectives = (directives: AgentUiDirectives) => {
    if (
      directives.activeTab === 'map' ||
      (directives.focusVenueIds && directives.focusVenueIds.length > 0)
    ) {
      setActiveWindow(null);
    }
    if (directives.focusVenueIds && directives.focusVenueIds.length > 0) {
      setFocusedMapVenueId(directives.focusVenueIds[0]);
    }
    if (directives.activeTab) {
      setStep(directives.activeTab);
    }
    if (directives.openPassesDrawer) {
      setPassesDrawerOpen(true);
    }
  };

  const stepIndex = step === 'select' ? 0 : step === 'schedule' ? 1 : 2;
  const activeOverridesList = Object.values(snapshot.stageOverrides);

  return (
    <div className="min-h-dvh overflow-x-clip text-ink">
      <RoadWipe trigger={step} />
      <PaperTicker />

      {/* Desktop halftone road margins */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 left-[max(2rem,calc(50%-28rem))] hidden w-12 lg:block"
      >
        <div className="road-spine absolute inset-0 opacity-85" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 right-[max(2rem,calc(50%-28rem))] hidden w-12 lg:block"
      >
        <div className="road-spine absolute inset-0 opacity-85" />
      </div>

      <main className="relative mx-auto min-h-dvh w-full max-w-md overflow-x-clip px-4 md:max-w-lg">
        {/* Persistent Top Header */}
        <header className="pt-[max(0.85rem,env(safe-area-inset-top))] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <LogoSticker
                width={108}
                className="h-auto w-[70px] shrink-0 sm:w-[110px]"
              />
              {/* Live ticking Festival Clock Pill */}
              <span
                data-testid="fan-live-clock"
                className={cn(
                  'inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full border-2 border-ink px-2 font-mono text-[11px] font-bold tabular-nums sm:min-h-[36px] sm:px-2.5 sm:text-[12px]',
                  hasStageDelays ? 'bg-pink-soft text-ink' : 'bg-paper text-ink',
                )}
                title="Ora curentă în festival"
              >
                <IconClock size={12} className="text-ultramarine" />
                <span>{liveClock.hhmm}</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <FanPassesHeaderButton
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
                className="sticker inline-flex min-h-[44px] shrink-0 items-center gap-1 bg-paper px-2 text-[11.5px] font-bold whitespace-nowrap text-ink transition-transform active:scale-95 cursor-pointer sm:px-3 sm:text-[13px]"
              >
                <IconUsers size={13} className="text-ultramarine" />
                <span
                  id="selected-group-size-readout"
                  className="font-mono tabular-nums"
                >
                  {groupSize}p
                </span>
                <span aria-hidden="true" className="text-ink-3">
                  ·
                </span>
                <span className="font-mono text-[11px] font-extrabold text-pink-deep">
                  {effectiveCrew.joinCode}
                </span>
              </button>
            </div>
          </div>

          {/* Concise 1-line heads-up if a stage has an active live delay */}
          {activeOverridesList.length > 0 ? (
            <div className="mt-2.5 rounded-[10px] border-[1.5px] border-ink bg-pink-soft px-3 py-1.5 text-[12px] font-bold text-ink">
              Orar actualizat live:{' '}
              {activeOverridesList
                .map((ov) => ov.noteRo || ov.stage || ov.setId)
                .join(' · ')}
            </div>
          ) : null}

          {/* Always-unlocked 3-tab RoadProgress: Lineup · Program · Hartă 3D */}
          <div className="mt-3.5">
            <RoadProgress
              current={stepIndex}
              steps={[
                {
                  id: 'lineup',
                  label: 'Lineup',
                  enabled: true,
                  onSelect: backToSelector,
                },
                {
                  id: 'program',
                  label: 'Program',
                  enabled: true,
                  onSelect: openSchedule,
                },
                {
                  id: 'harta',
                  label: 'Hartă 3D',
                  enabled: true,
                  onSelect: openMapFreely,
                },
              ]}
            />
          </div>
        </header>

        {/* Effortless Quick Agree/Refuse Notifications & Biletele Mele Drawer */}
        <FanQuickNotificationsAndPasses
          crewId={crewId}
          snapshot={snapshot}
          myBookings={myBookings}
          myFlowPasses={myFlowPasses}
          myStandbyRequests={myStandbyRequests}
          myPendingEscrows={myPendingEscrows}
          drawerOpen={passesDrawerOpen}
          onCloseDrawer={() => setPassesDrawerOpen(false)}
          onFocusVenueOnMap={focusVenueOnMap}
        />

        {/* Active Page View */}
        {step === 'map' ? (
          <Suspense key="map-explorer-view" fallback={<MapLoading />}>
            <MapExplorerView
              crewId={crewId}
              crew={effectiveCrew}
              windowContext={activeWindow}
              initialFocusVenueId={focusedMapVenueId}
              onOpenMyPasses={() => setPassesDrawerOpen(true)}
              onBack={openSchedule}
            />
          </Suspense>
        ) : step === 'schedule' ? (
          <MyScheduleView
            key="schedule-view"
            selectedArtists={selectedArtists}
            groupSize={groupSize}
            concertBufferMinutes={concertBufferMinutes}
            myBookings={myBookings}
            myFlowPasses={myFlowPasses}
            myStandbyRequests={myStandbyRequests}
            sessions={snapshot.sessions}
            onOpenPasses={() => setPassesDrawerOpen(true)}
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
            className="pb-28"
          >
            {/* Effortless 1-Tap AI Entry Card right at top */}
            <section className="pt-2 pb-3">
              <BubbleText
                as="h1"
                animate
                delay={0.08}
                stagger={0.022}
                className="text-[36px] leading-[1.04] sm:text-[44px]"
              >
                Spune ce vrei să faci azi
              </BubbleText>
              <p className="mt-2 max-w-[38ch] text-[15px] leading-relaxed font-medium text-ink-2">
                Alege-ți concertele mai jos sau spune-ne într-o propoziție câți
                sunteți și ce vreți în pauză — ne ocupăm noi de rezervări și
                coadă.
              </p>

              <button
                type="button"
                onClick={() => setPlannerOpen(true)}
                className="road-sign sign-green mt-3.5 flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-[14px] font-extrabold transition-transform hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="h-5 w-5 shrink-0" strokeWidth={2.5} />
                  <span>Scrie-ți planul și primește totul gata făcut</span>
                </span>
                <ArrowRight className="h-5 w-5 shrink-0" strokeWidth={3} />
              </button>
            </section>

            {/* Stage filter tabs */}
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

            {/* Lineup road */}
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
                        <div key={artist.id} className="space-y-1">
                          <ArtistCard
                            artist={artist}
                            selected={selectedIdSet.has(artist.id)}
                            hasConflict={overlappingIds.has(artist.id)}
                            onToggle={toggleArtist}
                          />
                          {artist.overrideNoteRo ? (
                            <p className="inline-flex items-center rounded-[6px] border border-ink bg-pink-soft px-2 py-0.5 font-mono text-[11px] font-bold text-ink">
                              Orar live: {artist.overrideNoteRo}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </motion.div>
        )}
      </main>

      {/* Single Persistent Bottom Planner Bar + Conversational Sheet */}
      <FanPlannerSheet
        crewId={crewId}
        open={plannerOpen}
        onOpenChange={setPlannerOpen}
        onUiDirectives={handleAgentUiDirectives}
      />

      {/* Group Settings, Shareable Crew Code & Quick Profile Switcher Sheet */}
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
              <div
                aria-hidden="true"
                className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-ink/20"
              />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="trip-settings-title"
                    className="font-display text-[26px] leading-none text-ink"
                  >
                    Grupul Tău · {effectiveCrew.joinCode}
                  </h2>
                  <p className="mt-1 text-[13px] font-semibold text-ink-2">
                    Trimite codul prietenilor ca să vedeți aceleași bilete
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Închide"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-paper-bg text-ink hover:bg-pink cursor-pointer active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={3} />
                </button>
              </div>

              {/* Group size */}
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
                        onClick={() => updateGroupSize(size)}
                        className={cn(
                          'min-h-[46px] rounded-[12px] border-2 font-mono text-[15px] font-bold tabular-nums transition-transform active:scale-95 cursor-pointer',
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

              {/* Current zone */}
              <div className="mt-5">
                <p className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
                  <IconPin size={18} className="text-arrow-deep" />
                  Unde sunteți acum?
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {FESTIVAL_ZONE_OPTIONS.map((z) => {
                    const active = effectiveCrew.originAnchorId === z.id;
                    return (
                      <button
                        key={z.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateOriginZone(z.id)}
                        className={cn(
                          'min-h-[42px] rounded-[10px] border-2 px-3 text-[13px] font-extrabold cursor-pointer',
                          active
                            ? 'border-ink bg-ultramarine text-paper'
                            : 'border-ink/25 bg-paper-bg text-ink',
                        )}
                      >
                        {z.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Buffer minutes */}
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
                        onClick={() => updateBuffer(buf)}
                        className={cn(
                          'min-h-[46px] rounded-[12px] border-2 font-mono text-[15px] font-bold tabular-nums transition-transform active:scale-95 cursor-pointer',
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

              {/* Join existing crew by code or switch profile */}
              <div className="mt-5 rounded-[14px] border-2 border-ink/20 bg-paper-dim p-3.5">
                <p className="text-[13px] font-extrabold text-ink">
                  Ai codul unui prieten? (ex: NIB-P2)
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                    placeholder="NIB-XX"
                    className="h-11 min-w-0 flex-1 rounded-[10px] border-2 border-ink bg-paper px-3 font-mono text-[16px] font-bold uppercase text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => void handleJoinByCode()}
                    className="road-sign sign-blue inline-flex h-11 shrink-0 items-center px-4 text-[13px] font-extrabold whitespace-nowrap cursor-pointer"
                  >
                    Intră în grup
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCreateFreshCrew()}
                  className="road-sign sign-paper mt-2 inline-flex min-h-[42px] w-full items-center justify-center px-3 text-[12.5px] font-extrabold whitespace-nowrap cursor-pointer"
                >
                  Creează un grup nou
                </button>

                {/* Collapsible quick switcher across active crews with explicit demo caption */}
                {Object.keys(snapshot.crews).length > 1 ? (
                  <details className="mt-3 rounded-[10px] border border-dashed border-ink/30 bg-paper-bg p-2.5">
                    <summary className="cursor-pointer text-[11.5px] font-extrabold text-ink-2">
                      Pentru demo: comută rapid între grupuri pe același ecran
                    </summary>
                    <p className="mt-1 text-[11px] leading-snug font-semibold text-ink-2">
                      Îți permite să preiei oricare alt grup din festival (ex: Grupul Plaza) ca să aprobi manual o rocadă fără al doilea telefon.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {Object.values(snapshot.crews)
                        .slice(0, 10)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void handleSwitchToCrew(c.id)}
                            className={cn(
                              'rounded-[8px] border px-2 py-1 font-mono text-[11px] font-bold cursor-pointer',
                              c.id === crewId
                                ? 'border-ink bg-ink text-arrow'
                                : 'border-ink/30 bg-paper text-ink',
                            )}
                          >
                            {c.name} ({c.joinCode})
                          </button>
                        ))}
                    </div>
                  </details>
                ) : null}

                {joinCodeFeedback ? (
                  <p className="mt-2 text-[12px] font-extrabold text-ultramarine">
                    {joinCodeFeedback}
                  </p>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="road-sign sign-green mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 text-[15px] font-extrabold cursor-pointer active:scale-[0.98]"
              >
                Salvează
                <ArrowRight className="h-5 w-5" strokeWidth={3} />
              </button>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
