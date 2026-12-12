import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { CATEGORY_META } from '@/data/mockVenues';
import type {
  ActiveWindowContext,
  RankedVenueResult,
} from '@/utils/activityCalculator';
import { cn } from '@/lib/cn';

export interface VenueRankingCardProps {
  item: RankedVenueResult;
  selected: boolean;
  locked: boolean;
  windowContext: ActiveWindowContext | null;
  onSelect: (venueId: string) => void;
  onLockRoute: (venueId: string) => void;
}

export function VenueRankingCard({
  item,
  selected,
  locked,
  windowContext,
  onSelect,
  onLockRoute,
}: VenueRankingCardProps) {
  const {
    venue,
    rank,
    walkMinutes,
    queueWaitMinutes,
    activityDurationMinutes,
    timeToEnterMinutes,
    totalCompletionMinutes,
    fitsInWindow,
    bufferLeftMinutes,
  } = item;

  const cat = CATEGORY_META[venue.category];
  const safeTotal = Math.max(1, totalCompletionMinutes);
  const walkPct = Math.max(8, Math.round((walkMinutes / safeTotal) * 100));
  const queuePct = Math.max(
    queueWaitMinutes > 0 ? 8 : 0,
    Math.round((queueWaitMinutes / safeTotal) * 100),
  );
  const actPct = Math.max(12, 100 - walkPct - queuePct);

  return (
    <div
      id={`venue-card-${venue.id}`}
      data-testid={`venue-card-${venue.id}`}
      data-rank={rank}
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
        locked
          ? 'border-emerald-400/70 bg-[#0D1E1E] shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]'
          : selected
            ? 'border-night-cobalt bg-[#111D34] shadow-[0_0_24px_-8px_rgba(59,130,246,0.55)]'
            : !fitsInWindow
              ? 'border-amber-400/25 bg-[#12131C] hover:border-amber-400/45'
              : 'border-white/10 bg-[#101522] hover:border-white/22 hover:bg-[#141B2D]',
      )}
    >
      {/* Top Row: Rank Badge + Name + Total Completion Badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-bold',
                rank === 1 && fitsInWindow
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                  : 'bg-white/10 text-white border border-white/12',
              )}
            >
              {rank === 1 && fitsInWindow
                ? '#1 Cea mai rapidă opțiune'
                : `#${rank}`}
            </span>
            <span
              className={cn(
                'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium',
                cat.badgeClass,
              )}
            >
              {cat.labelRo}
            </span>
          </div>

          <h3 className="mt-2 text-[15px] font-semibold tracking-[-0.015em] text-white leading-snug">
            {venue.name}
          </h3>
          <p className="mt-0.5 text-xs text-night-secondary truncate">
            {venue.tagline}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <div
            className={cn(
              'inline-flex items-center rounded-xl border px-2.5 py-1 font-mono text-xs font-bold tabular-nums',
              !fitsInWindow
                ? 'border-amber-400/35 bg-amber-500/14 text-amber-200'
                : rank === 1
                  ? 'border-emerald-400/40 bg-emerald-500/16 text-emerald-300'
                  : 'border-white/14 bg-white/[0.06] text-white',
            )}
          >
            Gata în {totalCompletionMinutes} min
          </div>
          <p className="mt-1 font-mono text-[11px] text-night-secondary tabular-nums">
            Intri în {timeToEnterMinutes} min
          </p>
        </div>
      </div>

      {/* Visual 3-Part Breakdown Bar */}
      <div className="mt-3">
        <div
          aria-hidden="true"
          className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06] gap-0.5"
        >
          <div
            style={{ width: `${walkPct}%` }}
            className="h-full rounded-l-full bg-sky-400"
          />
          <div
            style={{ width: `${queuePct}%` }}
            className="h-full bg-amber-400"
          />
          <div
            style={{ width: `${actPct}%` }}
            className="h-full rounded-r-full bg-emerald-400"
          />
        </div>

        {/* Formula Breakdown Chips */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
          <span className="inline-flex items-center rounded-lg border border-sky-400/20 bg-sky-500/10 px-2 py-0.5 text-sky-200">
            🚶 Mers: {walkMinutes} min
          </span>
          <span className="inline-flex items-center rounded-lg border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-amber-200">
            ⏳ Coadă: {queueWaitMinutes} min ({venue.peopleInQueue} pers)
          </span>
          <span className="inline-flex items-center rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
            🎯 Activitate: {activityDurationMinutes} min
          </span>
        </div>
      </div>

      {/* Concert Safety Badge (when opened from a free window) */}
      {windowContext && bufferLeftMinutes !== null ? (
        <div
          data-testid={`safety-badge-${venue.id}`}
          className={cn(
            'mt-3 rounded-xl border px-3 py-2 text-xs font-medium leading-snug',
            fitsInWindow
              ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
              : 'border-red-400/35 bg-red-500/14 text-red-200',
          )}
        >
          {fitsInWindow
            ? `✅ Ajungi la ${windowContext.toStage} cu ${bufferLeftMinutes} min rezervă`
            : `⚠️ Risc de întârziere la concert (+${Math.abs(bufferLeftMinutes)} min peste pauză)`}
        </div>
      ) : null}

      {/* Primary Action Button on Selected / Locked Card */}
      {selected || locked ? (
        <div className="mt-3.5">
          <button
            type="button"
            id={`choose-route-btn-${venue.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onLockRoute(venue.id);
            }}
            className={cn(
              'inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
              locked
                ? 'border border-emerald-400/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/28'
                : 'bg-night-cobalt text-white shadow-[0_0_20px_-4px_rgba(59,130,246,0.75)] hover:bg-blue-500',
            )}
          >
            {locked ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>Traseu activ selectat — vezi QR check-in sus</span>
              </>
            ) : (
              <>
                <span>Alege traseul ăsta</span>
                <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
              </>
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}
