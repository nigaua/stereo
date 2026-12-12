import { PlusCircle } from 'lucide-react';
import { CATEGORY_META } from '@/data/mockVenues';
import type {
  ActiveWindowContext,
  RankedVenueOption,
} from '@/utils/routeCalculator';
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

export function VenueRankingCard({
  option,
  groupSize,
  nextStopNumber,
  selected,
  windowContext,
  onSelect,
  onAddToRoute,
}: VenueRankingCardProps) {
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

  const cat = CATEGORY_META[venue.category];
  const safeTotal = Math.max(1, legAndOnwardTotal);
  const walkPct = Math.max(8, Math.round((walkToVenueMinutes / safeTotal) * 100));
  const queuePct =
    timing.queueWaitMinutes > 0
      ? Math.max(8, Math.round((timing.queueWaitMinutes / safeTotal) * 100))
      : 0;
  const servicePct = Math.max(
    8,
    Math.round((timing.groupServiceMinutes / safeTotal) * 100),
  );
  const dwellPct =
    timing.dwellMinutes > 0
      ? Math.max(8, Math.round((timing.dwellMinutes / safeTotal) * 100))
      : 0;
  const onwardPct =
    windowContext && walkToConcertMinutes > 0
      ? Math.max(8, 100 - walkPct - queuePct - servicePct - dwellPct)
      : 0;

  return (
    <div
      id={`venue-card-${venue.id}`}
      data-testid={`venue-card-${venue.id}`}
      data-rank={rank}
      data-feasible={fitsInBudget ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
      onClick={() => onSelect(venue.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(venue.id);
        }
      }}
      className={cn(
        'w-full text-left rounded-2xl border p-4 transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-night-cobalt',
        !fitsInBudget
          ? 'border-red-500/25 bg-[#150E13] opacity-85 hover:opacity-100'
          : selected
            ? 'border-night-cobalt bg-[#111D34] shadow-[0_0_24px_-8px_rgba(59,130,246,0.55)]'
            : 'border-white/10 bg-[#101522] hover:border-white/22 hover:bg-[#141B2D]',
      )}
    >
      {/* Top Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {fitsInBudget ? (
              <span
                className={cn(
                  'inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-bold',
                  rank === 1
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                    : 'bg-white/10 text-white border border-white/12',
                )}
              >
                {rank === 1 ? '#1 Cel mai rapid' : `#${rank}`}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-md border border-red-400/35 bg-red-500/16 px-2 py-0.5 font-mono text-[11px] font-bold text-red-200">
                Blocat
              </span>
            )}
            <span
              className={cn(
                'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium',
                cat.badgeClass,
              )}
            >
              {cat.pillLabel}
            </span>
          </div>

          <h3 className="mt-2 text-[15px] font-semibold tracking-[-0.015em] text-white leading-snug">
            {venue.name}
          </h3>
          <p className="mt-0.5 text-xs text-night-secondary truncate">
            {venue.serviceMode === 'PARALLEL_STATIONS'
              ? `${venue.activeStations} ${venue.activeStations === 1 ? 'stație' : 'stații/cabine'} • ${timing.totalQueuePeople} la coadă${venue.groupOrderTogether ? ' • comandă comună' : ''}`
              : `Ture de ${venue.batchCapacity} locuri (${venue.availableSpotsNow} libere) • ${timing.totalQueuePeople} la coadă`}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <div
            className={cn(
              'inline-flex items-center rounded-xl border px-2.5 py-1 font-mono text-xs font-bold tabular-nums',
              !fitsInBudget
                ? 'border-red-400/35 bg-red-500/14 text-red-200'
                : rank === 1
                  ? 'border-emerald-400/40 bg-emerald-500/16 text-emerald-300'
                  : 'border-white/14 bg-white/[0.06] text-white',
            )}
          >
            {windowContext
              ? `${legAndOnwardTotal} min total`
              : `Gata în ${legFinishMinutes} min`}
          </div>
          {windowContext && reserveLeftMinutes !== null && fitsInBudget ? (
            <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-300 tabular-nums">
              Rezervă: +{reserveLeftMinutes} min
            </p>
          ) : (
            <p className="mt-1 font-mono text-[11px] text-night-secondary tabular-nums">
              Oprire: {legFinishMinutes} min
            </p>
          )}
        </div>
      </div>

      {/* Stacked Breakdown Bar */}
      <div className="mt-3">
        <div
          aria-hidden="true"
          className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06] gap-0.5"
        >
          <div style={{ width: `${walkPct}%` }} className="h-full bg-sky-400" />
          {queuePct > 0 ? (
            <div
              style={{ width: `${queuePct}%` }}
              className="h-full bg-amber-400"
            />
          ) : null}
          <div
            style={{ width: `${servicePct}%` }}
            className="h-full bg-blue-500"
          />
          {dwellPct > 0 ? (
            <div
              style={{ width: `${dwellPct}%` }}
              className="h-full bg-cyan-400"
            />
          ) : null}
          {onwardPct > 0 ? (
            <div
              style={{ width: `${onwardPct}%` }}
              className="h-full bg-emerald-400"
            />
          ) : null}
        </div>

        {/* Distinct Transparent Breakdown Pills */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
          <span className="inline-flex items-center rounded-lg border border-sky-400/20 bg-sky-500/10 px-2 py-0.5 text-sky-200">
            🚶 Mers: {walkToVenueMinutes}m
          </span>
          <span className="inline-flex items-center rounded-lg border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-amber-200">
            ⏳ Coadă: {timing.queueWaitMinutes}m
          </span>
          <span className="inline-flex items-center rounded-lg border border-blue-400/25 bg-blue-500/12 px-2 py-0.5 text-blue-200">
            ⚡ Comandă/Intrare: {timing.groupServiceMinutes}m
            {!venue.groupOrderTogether && groupSize > 1
              ? ` (${groupSize} pers)`
              : ''}
          </span>
          {timing.dwellMinutes > 0 ? (
            <span className="inline-flex items-center rounded-lg border border-cyan-400/20 bg-cyan-500/10 px-2 py-0.5 text-cyan-200">
              🍽️ Stat: {timing.dwellMinutes}m
            </span>
          ) : null}
          {windowContext ? (
            <span className="inline-flex items-center rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
              🎵 Spre {windowContext.toStage}: {walkToConcertMinutes}m
            </span>
          ) : null}
        </div>
      </div>

      {/* Budget Verdict Banner */}
      {windowContext && reserveLeftMinutes !== null ? (
        <div
          data-testid={`budget-verdict-${venue.id}`}
          className={cn(
            'mt-3 rounded-xl border px-3 py-2 text-xs font-medium leading-snug',
            fitsInBudget
              ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
              : 'border-red-400/35 bg-red-500/15 text-red-200',
          )}
        >
          {fitsInBudget
            ? `✅ Rezervă rămasă: +${reserveLeftMinutes} min până la ținta ta (${windowContext.targetArrivalHHMM} la ${windowContext.toStage})`
            : `⛔ Nu e destul timp — ați întârzia cu +${Math.abs(reserveLeftMinutes)} min peste ținta voastră la ${windowContext.toStage}`}
        </div>
      ) : null}

      {/* Add-to-Route Action Button */}
      <div className="mt-3">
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
            'inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition',
            fitsInBudget
              ? 'bg-night-cobalt text-white shadow-[0_0_18px_-4px_rgba(59,130,246,0.7)] hover:bg-blue-500 active:scale-[0.98] cursor-pointer'
              : 'border border-red-400/25 bg-red-500/10 text-red-300/60 cursor-not-allowed',
          )}
        >
          <PlusCircle className="h-4 w-4" />
          <span>
            {!fitsInBudget
              ? 'Nu încape în fereastra ta'
              : nextStopNumber === 1
                ? 'Adaugă în rută'
                : `Adaugă ca oprirea #${nextStopNumber}`}
          </span>
        </button>
      </div>
    </div>
  );
}
