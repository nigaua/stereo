import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Compass,
  Music2,
  Sparkles,
  Waves,
} from 'lucide-react';
import type { ArtistSet } from '@/data/mockLineup';
import {
  buildScheduleTimeline,
  formatArtistCountRo,
  formatFreeWindowHeader,
  type FreeWindow,
} from '@/lib/schedule';
import { STAGE_STYLES } from '@/components/ArtistCard';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.3 };

export interface MyScheduleViewProps {
  selectedArtists: ArtistSet[];
  groupSize: number;
  concertBufferMinutes: number;
  onBack: () => void;
  onExploreMapNow: () => void;
  onFillFreeWindow: (window: FreeWindow) => void;
}

export function MyScheduleView({
  selectedArtists,
  groupSize,
  concertBufferMinutes,
  onBack,
  onExploreMapNow,
  onFillFreeWindow,
}: MyScheduleViewProps) {
  const { entries, freeWindows, usableWindows, overlappingIds } =
    buildScheduleTimeline(selectedArtists, concertBufferMinutes);

  const totalUsableMinutes = usableWindows.reduce(
    (sum, w) => sum + Math.max(0, w.usableBudgetMinutes),
    0,
  );

  return (
    <motion.div
      key="my-schedule"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={SPRING}
      className="pb-12"
    >
      {/* Top Back Bar */}
      <div className="sticky top-0 z-20 -mx-4 px-4 pt-3 pb-3 bg-[#090D17]/95 backdrop-blur-xl border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            id="back-to-lineup-btn"
            onClick={onBack}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-semibold text-white transition hover:bg-white/[0.1] active:scale-[0.97] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>Modifică artiștii</span>
          </button>

          <span className="rounded-lg border border-white/10 bg-[#101522] px-2.5 py-1 font-mono text-[11px] font-medium text-night-secondary tabular-nums">
            👥 {groupSize} pers. · -{concertBufferMinutes}m
          </span>
        </div>
      </div>

      {/* Summary Header */}
      <section className="pt-5 pb-4">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-[#111726] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-blue-300 uppercase">
          NIBIRU FESTIVAL • PROGRAMUL TĂU
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-[-0.03em] text-white leading-tight">
          Concertele tale protejate și pauzele libere
        </h1>
        <p className="mt-1.5 text-sm text-night-secondary leading-relaxed">
          Calculăm bugetul real al fiecărei ferestre cu{' '}
          <strong className="text-white">{concertBufferMinutes} min</strong>{' '}
          rezervă înainte de concert, pentru un grup de{' '}
          <strong className="text-white">
            {groupSize === 1 ? '1 persoană' : `${groupSize} persoane`}
          </strong>
          .
        </p>

        {/* Direct 3D Map Launch CTA */}
        <button
          type="button"
          id="explore-3d-map-now-btn"
          onClick={onExploreMapNow}
          className="mt-4 inline-flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl border border-cyan-400/35 bg-[#0E1E2B] px-4 text-xs font-semibold text-cyan-100 shadow-[0_10px_28px_-14px_rgba(34,211,238,0.5)] transition hover:border-cyan-300/60 hover:bg-[#122638] active:scale-[0.985] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Compass className="h-4 w-4 text-cyan-400 shrink-0" />
            <span>Explorează Harta 3D acum</span>
          </span>
          <ArrowRight
            className="h-4 w-4 text-cyan-300 shrink-0"
            strokeWidth={2.2}
          />
        </button>

        {/* Compact Metrics Strip */}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl border border-white/10 bg-[#101522] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-xs text-night-secondary">
              <Music2 className="h-3.5 w-3.5 text-night-cobalt" />
              <span>Must-See</span>
            </div>
            <p className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
              {formatArtistCountRo(selectedArtists.length)}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-xs text-emerald-200/90">
              <Clock className="h-3.5 w-3.5 text-emerald-400" />
              <span>Ferestre utile</span>
            </div>
            <p className="mt-1 font-mono text-lg font-semibold text-emerald-300 tabular-nums">
              {usableWindows.length === 0
                ? '0 pauze lungi'
                : `${usableWindows.length} (${totalUsableMinutes} min)`}
            </p>
          </div>
        </div>

        {overlappingIds.size > 0 ? (
          <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-500/12 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
            ⚠️ Ai artiști care se suprapun ca orar. Îi păstrăm pe toți în
            program, dar poți reveni oricând din „Modifică artiștii” dacă vrei
            să alegi unul singur.
          </div>
        ) : null}
      </section>

      {/* Timeline & Windows */}
      <section className="mt-2">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-night-secondary">
            Cronologie &amp; Ferestre detectate
          </h2>
          <span className="font-mono text-[11px] text-night-muted tabular-nums">
            {freeWindows.length}{' '}
            {freeWindows.length === 1 ? 'interval' : 'intervale'}
          </span>
        </div>

        <div className="relative space-y-3">
          {entries.map((entry) => {
            if (entry.kind === 'concert') {
              const { set, hasConflict } = entry;
              const stageStyle = STAGE_STYLES[set.stage];

              return (
                <div
                  key={`concert-${set.id}`}
                  data-testid={`timeline-concert-${set.id}`}
                  className="rounded-2xl border border-white/10 bg-[#101522] px-4 py-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-white tabular-nums">
                          {set.startHHMM} – {set.endHHMM}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium',
                            stageStyle.badge,
                          )}
                        >
                          {set.stage}
                        </span>
                        {set.isHeadliner ? (
                          <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white uppercase">
                            HEADLINER
                          </span>
                        ) : null}
                      </div>

                      <h3 className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-white">
                        {set.artistName}
                      </h3>
                      <p className="text-xs text-night-secondary">{set.genre}</p>

                      {hasConflict ? (
                        <div className="mt-2 inline-flex items-center rounded-lg border border-amber-400/35 bg-amber-500/14 px-2 py-1 text-[11px] font-medium text-amber-200">
                          ⚠️ Suprapunere de program
                        </div>
                      ) : null}
                    </div>

                    <span className="shrink-0 rounded-lg border border-night-cobalt/35 bg-night-cobalt/14 px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-blue-300">
                      Protejat
                    </span>
                  </div>
                </div>
              );
            }

            const { window: win } = entry;

            // Short gap -> Warm "Plimbare pe faleză" recommendation
            if (win.isShortPromenadeGap) {
              return (
                <div
                  key={`window-${win.id}`}
                  data-testid={`promenade-gap-${win.id}`}
                  className="rounded-2xl border border-cyan-400/30 bg-[#0B1922] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                      <Waves className="h-3.5 w-3.5 text-cyan-400" />
                      <span>Plimbare pe faleză</span>
                    </span>
                    <span className="font-mono text-[11px] text-cyan-200/80 tabular-nums">
                      {win.startHHMM} – {win.endHHMM} ({win.rawGapMinutes}m)
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-cyan-50">
                    🌊 Timp scurt între concerte — nu merită să stați la coadă.
                    Vă puteți plimba liniștiți pe faleză spre{' '}
                    <strong>{win.toStage}</strong> ca să ajungeți cu{' '}
                    <strong>{win.bufferMinutes} min</strong> înainte!
                  </p>

                  <p className="font-mono text-[10px] text-cyan-200/70 tabular-nums">
                    Buget până la {win.targetArrivalHHMM}:{' '}
                    {Math.max(0, win.usableBudgetMinutes)}m • Drum direct{' '}
                    {win.fromStage} → {win.toStage}: {win.directStageWalkMinutes}
                    m
                  </p>
                </div>
              );
            }

            return (
              <div
                key={`window-${win.id}`}
                data-testid={`free-window-${win.id}`}
                className="relative rounded-2xl border border-emerald-400/35 bg-[#0E1E22] p-4 shadow-[0_8px_28px_-12px_rgba(16,185,129,0.35)]"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Fereastră liberă detectată</span>
                  </span>
                  <span className="text-emerald-200/80 tabular-nums">
                    Țintă {win.targetArrivalHHMM}
                  </span>
                </div>

                <p className="mt-1.5 font-mono text-sm font-semibold text-white leading-snug tabular-nums">
                  {formatFreeWindowHeader(win)}
                </p>

                <p className="mt-1 text-xs text-emerald-100/75">
                  Pauză {win.rawGapMinutes} min − {win.bufferMinutes} min buffer
                  înainte de {win.toArtist} ({win.endHHMM})
                </p>

                <button
                  type="button"
                  id={`fill-gap-btn-${win.id}`}
                  onClick={() => onFillFreeWindow(win)}
                  className="mt-3.5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-night-cobalt px-4 text-xs font-semibold text-white transition hover:bg-blue-500 active:scale-[0.98] cursor-pointer"
                >
                  <span>Umple pauza fără să ratezi concertul</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.2} />
                </button>
              </div>
            );
          })}
        </div>

        {selectedArtists.length < 2 ? (
          <div className="mt-4 rounded-2xl border border-white/10 bg-[#101522] p-4 text-center space-y-2">
            <p className="text-sm font-semibold text-white">
              Alege cel puțin 2 concerte pentru a detecta pauzele dintre ele
            </p>
            <p className="text-xs text-night-secondary leading-relaxed">
              Mai adaugă un artist din lineup (de exemplu NOVA K &amp; BASSLINE
              și TRAVIS WAVE) ca SetRoute să calculeze bugetul liber și drumul
              până la scenă.
            </p>
          </div>
        ) : null}
      </section>
    </motion.div>
  );
}
