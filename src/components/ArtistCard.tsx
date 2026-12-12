import { Check, Star } from 'lucide-react';
import type { ArtistSet, FestivalStage } from '@/data/mockLineup';
import { cn } from '@/lib/cn';

export const STAGE_STYLES: Record<
  FestivalStage,
  { badge: string; bar: string; dot: string }
> = {
  'Main Stage': {
    badge: 'border-amber-400/30 bg-amber-500/12 text-amber-300',
    bar: 'bg-amber-400',
    dot: 'bg-amber-400',
  },
  'Side Stage': {
    badge: 'border-sky-400/30 bg-sky-500/12 text-sky-300',
    bar: 'bg-sky-400',
    dot: 'bg-sky-400',
  },
  'Pulse Stage': {
    badge: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300',
    bar: 'bg-emerald-400',
    dot: 'bg-emerald-400',
  },
};

export interface ArtistCardProps {
  artist: ArtistSet;
  selected: boolean;
  hasConflict: boolean;
  onToggle: (id: string) => void;
}

export function ArtistCard({
  artist,
  selected,
  hasConflict,
  onToggle,
}: ArtistCardProps) {
  const stageStyle = STAGE_STYLES[artist.stage];

  return (
    <button
      type="button"
      id={`artist-card-${artist.id}`}
      data-selected={selected ? 'true' : 'false'}
      data-conflict={hasConflict ? 'true' : 'false'}
      aria-pressed={selected}
      onClick={() => onToggle(artist.id)}
      className={cn(
        'group relative w-full text-left rounded-2xl border px-3.5 py-3.5 transition-all duration-200 cursor-pointer active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-night-cobalt',
        selected
          ? 'border-night-cobalt bg-[#111D34] shadow-[0_0_26px_-8px_rgba(59,130,246,0.58)]'
          : 'border-white/10 bg-[#101522] hover:border-white/20 hover:bg-[#151C2E]',
      )}
    >
      <div className="flex items-start gap-3">
        {/* Chronological Time Column */}
        <div className="flex flex-col items-start shrink-0 w-[56px] pt-0.5">
          <span
            className={cn(
              'font-mono text-sm font-semibold leading-none tabular-nums',
              selected ? 'text-white' : 'text-night-ink',
            )}
          >
            {artist.startHHMM}
          </span>
          <span className="mt-1.5 font-mono text-[11px] leading-none tabular-nums text-night-muted">
            {artist.endHHMM}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'mt-2.5 h-1 w-6 rounded-full transition-opacity',
              stageStyle.bar,
              selected ? 'opacity-100' : 'opacity-55 group-hover:opacity-85',
            )}
          />
        </div>

        {/* Artist Details */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium leading-tight',
                stageStyle.badge,
              )}
            >
              {artist.stage}
            </span>
            {artist.isHeadliner ? (
              <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white uppercase">
                HEADLINER
              </span>
            ) : null}
          </div>

          <h3 className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-white leading-snug truncate">
            {artist.artistName}
          </h3>
          <p className="mt-0.5 text-xs text-night-secondary truncate">
            {artist.genre}
          </p>

          {selected && hasConflict ? (
            <div
              data-testid={`conflict-badge-${artist.id}`}
              className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/14 px-2 py-1 text-[11px] font-medium text-amber-200"
            >
              <span>⚠️ Suprapunere de program</span>
            </div>
          ) : null}
        </div>

        {/* Must-See Toggle Control */}
        <div className="shrink-0 flex flex-col items-end justify-between self-stretch pl-1">
          <span
            className={cn(
              'inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200',
              selected
                ? 'border-night-cobalt bg-night-cobalt text-white shadow-[0_0_16px_rgba(59,130,246,0.5)]'
                : 'border-white/12 bg-white/[0.04] text-night-secondary group-hover:border-white/25 group-hover:text-white',
            )}
          >
            {selected ? (
              <Check className="h-4 w-4" strokeWidth={2.5} />
            ) : (
              <Star className="h-4 w-4" strokeWidth={1.85} />
            )}
          </span>
          {selected ? (
            <span className="mt-2 font-mono text-[10px] font-semibold tracking-wide text-blue-300 uppercase">
              Nu ratez
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
}
