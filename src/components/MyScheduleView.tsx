import { useRef } from 'react';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import type { ArtistSet } from '@/data/mockLineup';
import type {
  BookingPass,
  FlowQueuePass,
  SessionSlot,
  StandbyRequest,
} from '@/core/domain/types';
import {
  buildScheduleTimeline,
  formatArtistCountRo,
  type FreeWindow,
} from '@/lib/schedule';
import { StageChip } from '@/components/ArtistCard';
import { BubbleText, FlipNumber } from '@/components/brand/Brand';
import { ScrollRoadArrow } from '@/components/brand/PaperEffects';
import {
  IconArrowRoute,
  IconClock,
  IconPin,
  IconShield,
  IconTicket,
  IconUTurn,
  IconWalk,
  IconWave,
} from '@/components/brand/RoadIcons';
import { tiltFor } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

export interface MyScheduleViewProps {
  selectedArtists: ArtistSet[];
  groupSize: number;
  concertBufferMinutes: number;
  myBookings?: readonly BookingPass[];
  myFlowPasses?: readonly FlowQueuePass[];
  myStandbyRequests?: readonly StandbyRequest[];
  sessions?: Record<string, SessionSlot>;
  onOpenPasses?: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onExploreMapNow: () => void;
  onFillFreeWindow: (window: FreeWindow) => void;
}

function Connector({ tone }: { tone: 'pink' | 'green' | 'blue' }) {
  const color = tone === 'pink' ? 'bg-pink' : tone === 'green' ? 'bg-arrow' : 'bg-ultramarine';
  return (
    <>
      <span
        aria-hidden="true"
        className={cn('absolute top-7 -left-[30px] h-[3px] w-[26px]', color)}
      />
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-[22px] -left-[38px] h-4 w-4 rounded-full border-2 border-ink ring-[3px] ring-paper-bg',
          color,
        )}
      />
    </>
  );
}

export function MyScheduleView({
  selectedArtists,
  groupSize,
  concertBufferMinutes,
  myBookings = [],
  myFlowPasses = [],
  myStandbyRequests = [],
  sessions = {},
  onOpenPasses,
  onBack,
  onOpenSettings,
  onExploreMapNow,
  onFillFreeWindow,
}: MyScheduleViewProps) {
  const motionKit = useBrandMotion();
  const scheduleRoadRef = useRef<HTMLDivElement | null>(null);
  const { entries, freeWindows, usableWindows, overlappingIds } =
    buildScheduleTimeline(selectedArtists, concertBufferMinutes);

  const totalUsableMinutes = usableWindows.reduce(
    (sum, w) => sum + Math.max(0, w.usableBudgetMinutes),
    0,
  );

  return (
    <motion.div
      key="my-schedule"
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="pb-28"
    >
      {/* Headline */}
      <section className="pt-2 pb-4">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            id="back-to-lineup-btn"
            onClick={onBack}
            className="road-sign sign-paper inline-flex min-h-[44px] items-center gap-2 px-3.5 text-[13px] font-extrabold cursor-pointer active:scale-95"
          >
            <IconUTurn size={18} />
            <span>Modifică artiștii</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex min-h-[44px] items-center rounded-full border-2 border-ink bg-paper px-3 font-mono text-[12px] font-bold text-ink tabular-nums shadow-[0_2px_6px_rgb(20_20_20/0.12)] transition-transform hover:bg-pink-soft active:scale-95 cursor-pointer"
          >
            {groupSize} pers. · -{concertBufferMinutes}m
          </button>
        </div>

        <BubbleText as="h1" animate delay={0.08} stagger={0.03} className="mt-5 text-[44px] leading-[1.02]">
          Drumul tău
        </BubbleText>
        <p className="mt-3 max-w-[36ch] text-[16px] leading-relaxed font-medium text-ink-2">
          Concertele sunt protejate. Calculăm bugetul fiecărei pauze cu{' '}
          <strong className="text-ink">{concertBufferMinutes} min</strong> rezervă, pentru{' '}
          <strong className="text-ink">
            {groupSize === 1 ? '1 persoană' : `${groupSize} persoane`}
          </strong>
          .
        </p>

        {/* Distance signs */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="road-sign sign-paper px-4 py-3.5">
            <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink-2 uppercase">
              Must-see
            </p>
            <p className="mt-1 font-mono text-[22px] leading-none font-bold text-ink">
              <FlipNumber value={selectedArtists.length} />
              <span className="ml-1.5 font-sans text-[14px] font-bold">
                {formatArtistCountRo(selectedArtists.length).replace(/^\d+\s*/, '')}
              </span>
            </p>
          </div>
          <div className="road-sign sign-green px-4 py-3.5">
            <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink/80 uppercase">
              Ferestre utile
            </p>
            <p className="mt-1 font-mono text-[22px] leading-none font-bold text-ink">
              {usableWindows.length === 0 ? (
                <span className="font-sans text-[16px]">0 pauze lungi</span>
              ) : (
                <>
                  <FlipNumber value={usableWindows.length} />
                  <span className="ml-1.5 text-[14px]">({totalUsableMinutes} min)</span>
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          id="explore-3d-map-now-btn"
          onClick={onExploreMapNow}
          className="road-sign sign-blue halftone-overlay mt-3 inline-flex min-h-[52px] w-full items-center justify-between gap-2 overflow-hidden px-4 text-[15px] font-extrabold transition-transform hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer"
        >
          <span className="relative z-10 inline-flex items-center gap-2.5">
            <IconPin size={20} />
            <span>Explorează harta 3D acum</span>
          </span>
          <ArrowRight className="relative z-10 h-5 w-5" strokeWidth={3} />
        </button>

        {overlappingIds.size > 0 ? (
          <div className="sticker mt-4 overflow-hidden bg-pink-soft text-ink">
            <span aria-hidden="true" className="caution-tape block h-2.5" />
            <p className="px-4 py-3 text-[14px] leading-relaxed font-semibold">
              Ai artiști care se suprapun ca orar. Îi păstrăm pe toți în program, dar
              poți reveni oricând din „Modifică artiștii” ca să alegi unul singur.
            </p>
          </div>
        ) : null}

        {myBookings.length > 0 ||
        myFlowPasses.length > 0 ||
        myStandbyRequests.length > 0 ? (
          <div
            data-testid="program-active-stops-card"
            className="sticker mt-4 space-y-2.5 bg-paper p-4 text-ink"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink-2 uppercase">
                Rezervările &amp; Opririle Tale
              </p>
              {onOpenPasses ? (
                <button
                  type="button"
                  onClick={onOpenPasses}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-[8px] border-[1.5px] border-ink bg-arrow px-2.5 text-[12px] font-extrabold text-ink cursor-pointer"
                >
                  <IconTicket size={14} />
                  <span>Bilete QR</span>
                </button>
              ) : null}
            </div>

            {myBookings.map((bk) => {
              const sess = sessions[bk.sessionId];
              return (
                <div
                  key={bk.id}
                  className="flex items-center justify-between gap-2 rounded-[10px] bg-arrow-soft px-3 py-2 text-[13px] font-bold"
                >
                  <span>
                    {bk.venueName}
                    {sess ? ` · ${sess.startHHMM}–${sess.endHHMM}` : ''}
                  </span>
                  <span className="shrink-0 font-mono text-[11.5px] whitespace-nowrap">
                    {bk.passCode}
                  </span>
                </div>
              );
            })}

            {myFlowPasses.map((fp) => (
              <div
                key={fp.id}
                className="flex items-center justify-between gap-2 rounded-[10px] bg-ultramarine-soft px-3 py-2 text-[13px] font-bold"
              >
                <span className="truncate">
                  {fp.stops.map((s) => s.venueName).join(' → ')}
                </span>
                <span className="shrink-0 font-mono text-[11.5px] whitespace-nowrap">
                  {fp.passCode}
                </span>
              </div>
            ))}

            {myStandbyRequests.map((stb) => (
              <div
                key={stb.id}
                className="rounded-[10px] bg-paper-dim px-3 py-2 text-[12.5px] font-bold text-ink-2"
              >
                În așteptare ({stb.partySize} pers.) — te anunțăm imediat ce se eliberează un loc.
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Timeline road */}
      <section className="mt-4" aria-labelledby="timeline-title">
        <div className="mb-4 flex items-center justify-between">
          <h2
            id="timeline-title"
            className="text-[14px] font-extrabold tracking-[0.06em] text-ink uppercase"
          >
            Cronologie &amp; pauze detectate
          </h2>
          <span className="font-mono text-[12px] font-bold text-ink-2 tabular-nums">
            {freeWindows.length} {freeWindows.length === 1 ? 'interval' : 'intervale'}
          </span>
        </div>

        <div ref={scheduleRoadRef} className="relative">
          <div
            aria-hidden="true"
            className="road-spine absolute top-0 bottom-0 left-[6px] w-7 rounded-[5px]"
          >
            <ScrollRoadArrow containerRef={scheduleRoadRef} />
          </div>
          <ol className="space-y-5 pl-[58px]">
            {entries.map((entry, idx) => {
              if (entry.kind === 'concert') {
                const { set, hasConflict } = entry;
                return (
                  <motion.li
                    key={`concert-${set.id}`}
                    className="relative"
                    {...motionKit.slapIn}
                    transition={{ ...motionKit.slap, delay: motionKit.reduced ? 0 : 0.05 * idx }}
                  >
                    <Connector tone="pink" />
                    <div
                      data-testid={`timeline-concert-${set.id}`}
                      className="ticket-stub crackle relative overflow-hidden bg-pink px-4 py-3.5 text-ink"
                      style={{ rotate: `${tiltFor(set.id, 1)}deg` }}
                    >
                      {hasConflict ? (
                        <span aria-hidden="true" className="caution-tape absolute inset-x-0 top-0 h-2" />
                      ) : null}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[15px] font-bold tabular-nums">
                              {set.startHHMM} – {set.endHHMM}
                            </span>
                            <StageChip stage={set.stage} />
                            {set.isHeadliner ? (
                              <span className="inline-flex items-center rounded-[5px] border-[1.5px] border-ink bg-paper px-1.5 py-[3px] font-mono text-[10px] leading-none font-bold tracking-[0.06em] text-ink uppercase">
                                Headliner
                              </span>
                            ) : null}
                          </div>
                          <h3 className="mt-1.5 text-[18px] leading-tight font-extrabold">
                            {set.artistName}
                          </h3>
                          <p className="text-[13px] font-medium text-ink/80">{set.genre}</p>
                          {hasConflict ? (
                            <p className="mt-2 inline-flex items-center rounded-[6px] border-[1.5px] border-ink bg-paper px-2 py-0.5 font-mono text-[11px] font-bold text-pink-deep">
                              Suprapunere de program
                            </p>
                          ) : null}
                        </div>
                        <span className="stamp shrink-0 rotate-[-7deg] text-[11px]">
                          <IconShield size={13} />
                          Protejat
                        </span>
                      </div>
                    </div>
                  </motion.li>
                );
              }

              const { window: win } = entry;

              if (win.isShortPromenadeGap) {
                return (
                  <motion.li
                    key={`window-${win.id}`}
                    className="relative"
                    initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, rotate: -10 }}
                    whileInView={motionKit.reduced ? { opacity: 1 } : { opacity: 1, rotate: 0 }}
                    viewport={{ once: true, amount: 0.5 }}
                    transition={motionKit.swing}
                    style={{ transformOrigin: '24px 0px' }}
                  >
                    <Connector tone="blue" />
                    <div
                      data-testid={`promenade-gap-${win.id}`}
                      className="road-sign sign-blue halftone-overlay anim-wave-bob relative overflow-hidden space-y-2 p-4"
                    >
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] uppercase">
                          <IconWave size={18} />
                          Plimbare pe faleză
                        </span>
                        <span className="font-mono text-[12px] font-semibold text-paper/90 tabular-nums">
                          {win.startHHMM} – {win.endHHMM} ({win.rawGapMinutes}m)
                        </span>
                      </div>
                      <p className="relative z-10 text-[14px] leading-relaxed text-paper">
                        Timp scurt între concerte, nu merită să stați la coadă. Plimbați-vă
                        pe faleză spre <strong>{win.toStage}</strong> ca să ajungeți cu{' '}
                        <strong>{win.bufferMinutes} min</strong> înainte.
                      </p>
                      <p className="relative z-10 font-mono text-[12px] text-paper/85 tabular-nums">
                        Buget până la {win.targetArrivalHHMM}:{' '}
                        {Math.max(0, win.usableBudgetMinutes)}m · Drum direct {win.fromStage} →{' '}
                        {win.toStage}: {win.directStageWalkMinutes}m
                      </p>
                    </div>
                  </motion.li>
                );
              }

              return (
                <motion.li
                  key={`window-${win.id}`}
                  className="relative pt-3"
                  initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, rotate: -12 }}
                  whileInView={motionKit.reduced ? { opacity: 1 } : { opacity: 1, rotate: 0 }}
                  viewport={{ once: true, amount: 0.45 }}
                  transition={motionKit.swing}
                  style={{ transformOrigin: '50% 0px' }}
                >
                  {/* Printed ink sign posts */}
                  <span aria-hidden="true" className="absolute top-0 left-[22%] h-4 w-[5px] rounded-sm bg-ink" />
                  <span aria-hidden="true" className="absolute top-0 right-[22%] h-4 w-[5px] rounded-sm bg-ink" />
                  <Connector tone="green" />
                  <div
                    data-testid={`free-window-${win.id}`}
                    className="road-sign sign-green p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] font-extrabold tracking-[0.08em] uppercase">
                      <span className="inline-flex items-center gap-1.5">
                        <IconArrowRoute size={16} />
                        Pauză liberă
                      </span>
                      <span className="font-mono tabular-nums">Țintă {win.targetArrivalHHMM}</span>
                    </div>

                    <div className="mt-2 flex items-end justify-between gap-3">
                      <div>
                        <p className="font-mono text-[44px] leading-none font-bold tracking-tight">
                          <FlipNumber value={Math.max(0, win.usableBudgetMinutes)} />
                          <span className="ml-1 font-sans text-[18px] font-extrabold">min</span>
                        </p>
                        <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums">
                          {win.startHHMM} – {win.targetArrivalHHMM} · {win.fromStage} → {win.toStage}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono text-[12px] font-bold text-ink/80 tabular-nums">
                        <IconWalk size={15} />
                        {win.directStageWalkMinutes}m
                      </span>
                    </div>

                    <p className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink/85">
                      <IconClock size={14} />
                      Pauză {win.rawGapMinutes} min − {win.bufferMinutes} min buffer înainte de{' '}
                      {win.toArtist}
                    </p>

                    <button
                      type="button"
                      id={`fill-gap-btn-${win.id}`}
                      onClick={() => onFillFreeWindow(win)}
                      className="mt-3.5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[10px] border-2 border-ink bg-ink px-4 text-[15px] font-extrabold text-arrow transition-transform hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer"
                    >
                      <span>Umple pauza fără să ratezi concertul</span>
                      <ArrowRight className="h-5 w-5 shrink-0" strokeWidth={3} />
                    </button>
                  </div>
                </motion.li>
              );
            })}
          </ol>
        </div>

        {selectedArtists.length < 2 ? (
          <div className="sticker mt-6 bg-paper p-5 text-center text-ink">
            <p className="text-[16px] font-extrabold">
              Alege cel puțin 2 concerte ca să găsim pauzele dintre ele
            </p>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">
              Mai adaugă un artist din lineup (de exemplu NOVA K &amp; BASSLINE și TRAVIS
              WAVE) ca SetRoute să calculeze bugetul liber și drumul până la scenă.
            </p>
          </div>
        ) : null}
      </section>
    </motion.div>
  );
}
