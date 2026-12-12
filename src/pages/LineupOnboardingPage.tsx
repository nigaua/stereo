import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Clock, Sparkles, Users } from 'lucide-react';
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
import type { ActiveWindowContext } from '@/utils/routeCalculator';
import { ArtistCard } from '@/components/ArtistCard';
import { MyScheduleView } from '@/components/MyScheduleView';
import { MapExplorerView } from '@/pages/MapExplorerView';
import { cn } from '@/lib/cn';

const STORAGE_KEY = 'setroute_nibiru_selected_artists_v1';
const GROUP_SIZE_STORAGE_KEY = 'setroute_nibiru_group_size_v1';
const BUFFER_STORAGE_KEY = 'setroute_nibiru_buffer_min_v1';

const GROUP_SIZE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const BUFFER_OPTIONS = [5, 10, 15, 20, 30] as const;

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.28 };

function loadInitialSelectedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(MOCK_LINEUP.map((a) => a.id));
    return parsed.filter(
      (id): id is string => typeof id === 'string' && validIds.has(id),
    );
  } catch {
    return [];
  }
}

function loadNumberPref(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      return Math.round(parsed);
    }
  } catch {
    // Ignore storage read error
  }
  return fallback;
}

export function LineupOnboardingPage() {
  const [selectedIds, setSelectedIds] = useState<string[]>(
    loadInitialSelectedIds,
  );
  const [groupSize, setGroupSize] = useState<number>(() =>
    loadNumberPref(GROUP_SIZE_STORAGE_KEY, 2, 1, 8),
  );
  const [concertBufferMinutes, setConcertBufferMinutes] = useState<number>(() =>
    loadNumberPref(BUFFER_STORAGE_KEY, 15, 5, 30),
  );
  const [activeStage, setActiveStage] = useState<StageFilter>('Toate scenele');
  const [step, setStep] = useState<'select' | 'schedule' | 'map'>('select');
  const [activeWindow, setActiveWindow] = useState<ActiveWindowContext | null>(
    null,
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [selectedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(GROUP_SIZE_STORAGE_KEY, String(groupSize));
    } catch {
      // Ignore
    }
  }, [groupSize]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        BUFFER_STORAGE_KEY,
        String(concertBufferMinutes),
      );
    } catch {
      // Ignore
    }
  }, [concertBufferMinutes]);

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
    const groups: Array<{ hourKey: number; label: string; sets: ArtistSet[] }> =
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
    setActiveWindow({
      id: win.id,
      startHHMM: win.startHHMM,
      endHHMM: win.endHHMM,
      targetArrivalHHMM: win.targetArrivalHHMM,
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
    setActiveWindow(null);
    setStep('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backToSchedule = () => {
    setStep('schedule');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink">
      {/* Subtle top coastal night illumination */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.14),transparent_70%)]"
      />

      <main className="relative mx-auto w-full max-w-md min-h-dvh px-4">
        <AnimatePresence mode="wait">
          {step === 'map' ? (
            <MapExplorerView
              key="map-explorer-view"
              windowContext={activeWindow}
              groupSize={groupSize}
              concertBufferMinutes={concertBufferMinutes}
              onBack={backToSchedule}
            />
          ) : step === 'schedule' ? (
            <MyScheduleView
              key="schedule-view"
              selectedArtists={selectedArtists}
              groupSize={groupSize}
              concertBufferMinutes={concertBufferMinutes}
              onBack={backToSelector}
              onExploreMapNow={openMapFreely}
              onFillFreeWindow={openMapFromWindow}
            />
          ) : (
            <motion.div
              key="selector-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={SPRING}
              className="pb-32"
            >
              {/* 1. Entry Header */}
              <header className="pt-6 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full border border-white/14 bg-[#111726] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-blue-300 uppercase">
                    NIBIRU FESTIVAL • ZIUA 1
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-night-secondary">
                    <Sparkles className="h-3 w-3 text-night-cobalt" />
                    SetRoute
                  </span>
                </div>

                <h1 className="mt-4 text-[26px] font-bold tracking-[-0.03em] text-white leading-[1.15]">
                  La ce artiști vrei neapărat să ajungi azi?
                </h1>
                <p className="mt-2 text-[14px] leading-relaxed text-night-secondary">
                  Alege-ți favoriții din lineup (16:00 – 03:00), iar SetRoute
                  îți păstrează concertele intacte și îți găsește experiențe
                  fără coadă în pauzele dintre ele.
                </p>

                {/* Group Size (1..8) & Concert Buffer (5..30 min) Controls */}
                <div className="mt-4 rounded-2xl border border-white/10 bg-[#101522] p-3.5 space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Users className="h-3.5 w-3.5 text-sky-400" />
                        <span>👥 Câți sunteți în grup?</span>
                      </span>
                      <span
                        id="selected-group-size-readout"
                        className="font-mono text-xs font-semibold text-sky-300 tabular-nums"
                      >
                        {groupSize === 1 ? '1 (doar eu)' : `${groupSize} pers.`}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {GROUP_SIZE_OPTIONS.map((size) => {
                        const active = groupSize === size;
                        return (
                          <button
                            key={size}
                            type="button"
                            id={`group-size-btn-${size}`}
                            onClick={() => setGroupSize(size)}
                            className={cn(
                              'min-h-[36px] rounded-xl border font-mono text-xs font-semibold tabular-nums transition active:scale-[0.97] cursor-pointer',
                              active
                                ? 'border-night-cobalt bg-night-cobalt text-white shadow-[0_0_14px_-4px_rgba(59,130,246,0.7)]'
                                : 'border-white/10 bg-[#0A0E18] text-night-secondary hover:border-white/25 hover:text-white',
                            )}
                          >
                            {size === 1 ? '1 (eu)' : size}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/[0.08] pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Clock className="h-3.5 w-3.5 text-emerald-400" />
                        <span>⏱️ Cu cât timp înainte la scenă?</span>
                      </span>
                      <span
                        id="selected-buffer-readout"
                        className="font-mono text-xs font-semibold text-emerald-300 tabular-nums"
                      >
                        {concertBufferMinutes} min
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-5 gap-1.5">
                      {BUFFER_OPTIONS.map((buf) => {
                        const active = concertBufferMinutes === buf;
                        return (
                          <button
                            key={buf}
                            type="button"
                            id={`buffer-btn-${buf}`}
                            onClick={() => setConcertBufferMinutes(buf)}
                            className={cn(
                              'min-h-[36px] rounded-xl border font-mono text-xs font-semibold tabular-nums transition active:scale-[0.97] cursor-pointer',
                              active
                                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                                : 'border-white/10 bg-[#0A0E18] text-night-secondary hover:border-white/25 hover:text-white',
                            )}
                          >
                            {buf}m
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </header>

              {/* 2. Sticky Stage Filter Tabs */}
              <div className="sticky top-0 z-20 -mx-4 px-4 py-2.5 bg-[#090D17]/95 backdrop-blur-xl border-y border-white/[0.08]">
                <div
                  role="tablist"
                  aria-label="Filtrează după scenă"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar"
                >
                  {STAGE_FILTERS.map((stage) => {
                    const isActive = activeStage === stage;
                    const selectedOnStage =
                      stage === 'Toate scenele'
                        ? selectedArtists.length
                        : selectedArtists.filter((a) => a.stage === stage)
                            .length;

                    return (
                      <button
                        key={stage}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        id={`stage-filter-${stage.toLowerCase().replace(/\s+/g, '-')}`}
                        onClick={() => setActiveStage(stage)}
                        className={cn(
                          'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-all cursor-pointer active:scale-[0.97]',
                          isActive
                            ? 'border-night-cobalt bg-night-cobalt text-white shadow-[0_0_18px_-4px_rgba(59,130,246,0.6)]'
                            : 'border-white/12 bg-[#101522] text-night-secondary hover:border-white/25 hover:text-white',
                        )}
                      >
                        <span>{stage}</span>
                        {selectedOnStage > 0 ? (
                          <span
                            className={cn(
                              'inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold tabular-nums',
                              isActive
                                ? 'bg-white/25 text-white'
                                : 'bg-night-cobalt/25 text-blue-300',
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

              {/* 3. Chronological Timeline List (16:00 – 03:00) */}
              <section
                aria-label="Program concerte 16:00 – 03:00"
                className="mt-5 space-y-6"
              >
                {groupedByHour.map((group) => (
                  <div key={group.hourKey} className="space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold tracking-wide text-night-secondary tabular-nums">
                        {group.label}
                      </span>
                      <div className="h-px flex-1 bg-white/[0.08]" />
                    </div>

                    <div className="space-y-2.5">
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
              </section>

              {/* 4. Sticky Bottom Summary Bar */}
              <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none">
                <div className="mx-auto w-full max-w-md px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <div className="pointer-events-auto night-glass rounded-2xl border border-white/15 p-3 shadow-[0_-10px_36px_rgba(0,0,0,0.68)]">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 pl-1">
                        <p
                          id="selected-artists-count"
                          className="text-sm font-semibold text-white tabular-nums truncate"
                        >
                          {selectedArtists.length === 0
                            ? '0 artiști aleși'
                            : formatArtistCountRo(selectedArtists.length)}
                        </p>
                        <p className="font-mono text-[11px] text-night-secondary truncate tabular-nums">
                          {selectedArtists.length === 0
                            ? `${groupSize} pers. · buffer ${concertBufferMinutes}m`
                            : overlappingIds.size > 0
                              ? 'Include suprapuneri'
                              : `${groupSize} pers. · -${concertBufferMinutes}m buffer`}
                        </p>
                      </div>

                      <button
                        type="button"
                        id="view-my-schedule-btn"
                        disabled={selectedArtists.length === 0}
                        onClick={openSchedule}
                        className={cn(
                          'inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all',
                          selectedArtists.length > 0
                            ? 'bg-night-cobalt text-white shadow-[0_0_22px_-4px_rgba(59,130,246,0.7)] hover:bg-blue-500 active:scale-[0.97] cursor-pointer'
                            : 'bg-white/10 text-night-muted cursor-not-allowed',
                        )}
                      >
                        <span>Vezi programul meu</span>
                        <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
