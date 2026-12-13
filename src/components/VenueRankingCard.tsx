import { motion } from 'motion/react';
import { ArrowRight, Plus } from 'lucide-react';
import type { ActiveWindowContext, RankedVenueOption } from '@/utils/routeCalculator';
import { CATEGORY_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { FlipNumber } from '@/components/brand/Brand';
import {
  CATEGORY_ICON,
  IconClock,
  IconQueue,
  IconStage,
  IconStop,
  IconWalk,
} from '@/components/brand/RoadIcons';
import { cn } from '@/lib/cn';

export interface VenueRankingCardProps {
  option: RankedVenueOption;
  groupSize: number;
  nextStopNumber: number;
  selected: boolean;
  windowContext: ActiveWindowContext | null;
  onSelect: (venueId: string) => void;
  onAddToRoute: (venueId: string) => void;
}

interface Segment {
  key: string;
  label: string;
  minutes: number;
  barClass: string;
  icon: typeof IconWalk;
}

/**
 * Venue ranking cardstock slip: rank sign, logo-pure 5-ink time bar,
 * one verdict line, one route-green action. Select and add are separate buttons.
 */
export function VenueRankingCard({
  option,
  groupSize,
  nextStopNumber,
  selected,
  windowContext,
  onSelect,
  onAddToRoute,
}: VenueRankingCardProps) {
  const motionKit = useBrandMotion();
  const {
    venue,
    rank,
    walkToVenueMinutes,
    timing,
    walkToConcertMinutes,
    legAndOnwardTotal,
    legFinishMinutes,
    fitsInBudget,
    reserveLeftMinutes,
  } = option;

  const cat = CATEGORY_BRAND[venue.category];
  const CatIcon = CATEGORY_ICON[venue.category];

  const segments: Segment[] = [
    { key: 'walk', label: 'Mers', minutes: walkToVenueMinutes, barClass: 'bg-zinc-300', icon: IconWalk },
    {
      key: 'queue',
      label: 'Coadă',
      minutes: timing.queueWaitMinutes,
      barClass: 'bg-pink',
      icon: IconQueue,
    },
    {
      key: 'service',
      label:
        venue.groupOrderTogether || groupSize === 1 ? 'Comandă/Intrare' : `Intrare (${groupSize} pers)`,
      minutes: timing.groupServiceMinutes,
      barClass: 'bg-violet-400',
      icon: IconClock,
    },
    {
      key: 'dwell',
      label: 'Activitate',
      minutes: timing.dwellMinutes,
      barClass: 'bg-teal-400',
      icon: CatIcon,
    },
    ...(windowContext
      ? [
          {
            key: 'onward',
            label: `Spre ${windowContext.toStage}`,
            minutes: walkToConcertMinutes,
            barClass: 'bg-arrow',
            icon: IconStage,
          },
        ]
      : []),
  ];
  const visibleSegments = segments.filter(
    (s) => s.minutes > 0 || s.key === 'walk' || s.key === 'service',
  );
  const totalForBar = Math.max(
    1,
    visibleSegments.reduce((sum, s) => sum + s.minutes, 0),
  );

  const headline = windowContext ? legAndOnwardTotal : legFinishMinutes;

  return (
    <motion.article
      id={`venue-card-${venue.id}`}
      data-testid={`venue-card-${venue.id}`}
      data-rank={rank}
      data-feasible={fitsInBudget ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
      layout={!motionKit.reduced}
      transition={motionKit.glide}
      className={cn(
        'sticker relative overflow-hidden text-ink transition-[background-color,box-shadow] duration-200',
        !fitsInBudget ? 'bg-paper-dim' : 'bg-paper',
        selected &&
          fitsInBudget &&
          'shadow-[0_0_0_3px_var(--color-paper),0_0_0_6px_var(--color-ultramarine),0_14px_24px_-10px_rgb(46_51_230/0.32)]',
      )}
    >
      {!fitsInBudget ? <span aria-hidden="true" className="caution-tape block h-2 w-full" /> : null}

      <button
        type="button"
        onClick={() => onSelect(venue.id)}
        aria-pressed={selected}
        aria-label={`Arată ${venue.name} pe hartă`}
        className="block w-full px-4 pt-4 pb-3 text-left cursor-pointer"
      >
        <div className="flex items-start gap-3">
          {/* Rank sign */}
          <span
            className={cn(
              'road-sign flex h-14 w-14 shrink-0 flex-col items-center justify-center',
              !fitsInBudget ? 'sign-stop' : rank === 1 ? 'sign-green' : 'sign-ink',
            )}
          >
            {!fitsInBudget ? (
              <IconStop size={22} />
            ) : (
              <span className="font-mono text-[22px] leading-none font-bold">#{rank}</span>
            )}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-[5px] px-1.5 py-[3px] text-[11px] leading-none font-extrabold tracking-[0.06em] uppercase ring-[1.5px] ring-ink',
                  cat.chip,
                )}
              >
                <CatIcon size={12} />
                {cat.label}
              </span>
              {fitsInBudget && rank === 1 ? (
                <span className="text-[12px] font-extrabold text-arrow-deep">Cel mai rapid</span>
              ) : null}
              {!fitsInBudget ? (
                <span className="text-[12px] font-extrabold text-pink-deep">Blocat</span>
              ) : null}
            </div>
            <h3 className="mt-1 text-[18px] leading-tight font-extrabold text-ink">{venue.name}</h3>
            <p className="mt-0.5 truncate text-[13px] font-medium text-ink-2">
              {venue.serviceMode === 'PARALLEL_STATIONS'
                ? `${venue.activeStations} ${venue.activeStations === 1 ? 'stație' : 'stații/cabine'} · ${timing.totalQueuePeople} la coadă${venue.groupOrderTogether ? ' · comandă comună' : ''}`
                : `Ture de ${venue.batchCapacity} locuri (${venue.availableSpotsNow} libere) · ${timing.totalQueuePeople} la coadă`}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono text-[30px] leading-none font-bold tracking-tight text-ink">
              <FlipNumber value={headline} />
            </p>
            <p className="mt-1 text-[11px] font-extrabold tracking-[0.06em] text-ink-2 uppercase">
              {windowContext ? 'min total' : 'gata în min'}
            </p>
          </div>
        </div>

        {/* Road bar: one leg, logo-pure 5-ink segments */}
        <div className="mt-3.5">
          <div
            aria-hidden="true"
            className="flex h-3.5 w-full gap-[3px] overflow-hidden rounded-full border-[1.5px] border-ink bg-ink p-[2px]"
          >
            {visibleSegments.map((s) => (
              <span
                key={s.key}
                className={cn('h-full rounded-full', s.barClass)}
                style={{ width: `${Math.max(6, (s.minutes / totalForBar) * 100)}%` }}
              />
            ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[12px] font-semibold text-ink-2 tabular-nums">
            {visibleSegments.map((s) => {
              const Icon = s.icon;
              return (
                <li key={s.key} className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className={cn('h-2.5 w-2.5 rounded-full border border-ink', s.barClass)}
                  />
                  <Icon size={13} />
                  <span>
                    {s.label}: {s.minutes}m
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </button>

      <div className="px-4 pb-4">
        {windowContext && reserveLeftMinutes !== null ? (
          <p
            data-testid={`budget-verdict-${venue.id}`}
            className={cn(
              'flex items-center gap-2 rounded-[10px] border-[1.5px] border-ink/25 px-3 py-2 text-[14px] leading-snug font-bold',
              fitsInBudget ? 'bg-arrow-soft text-ink' : 'bg-pink-soft text-ink',
            )}
          >
            {fitsInBudget ? (
              <>
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-ink bg-arrow text-ink">
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={3.2} />
                </span>
                Ajungi cu +{reserveLeftMinutes} min rezervă ({windowContext.targetArrivalHHMM} la{' '}
                {windowContext.toStage})
              </>
            ) : (
              <>
                <IconStop size={18} className="shrink-0 text-pink-deep" />
                Nu e destul timp: ați întârzia cu +{Math.abs(reserveLeftMinutes)} min la{' '}
                {windowContext.toStage}
              </>
            )}
          </p>
        ) : (
          <p className="font-mono text-[12px] font-semibold text-ink-2 tabular-nums">
            Oprire totală: {legFinishMinutes} min
          </p>
        )}

        <button
          type="button"
          id={`add-stop-btn-${venue.id}`}
          disabled={!fitsInBudget}
          onClick={(e) => {
            e.stopPropagation();
            if (fitsInBudget) {
              onAddToRoute(venue.id);
            }
          }}
          className={cn(
            'mt-3 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[15px] font-extrabold transition-transform',
            fitsInBudget
              ? 'road-sign sign-green hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer'
              : 'border-2 border-ink/20 bg-paper-bg text-ink-3 cursor-not-allowed',
          )}
        >
          <Plus className="h-5 w-5" strokeWidth={3} />
          <span>
            {!fitsInBudget
              ? 'Nu încape în fereastra ta'
              : nextStopNumber === 1
                ? 'Adaugă în rută'
                : `Adaugă ca oprirea #${nextStopNumber}`}
          </span>
        </button>
      </div>
    </motion.article>
  );
}
