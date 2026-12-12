import { useEffect, useRef } from 'react';
import { motion, useAnimate, useReducedMotion } from 'motion/react';
import { Plus } from 'lucide-react';
import type { ArtistSet, FestivalStage } from '@/data/mockLineup';
import { STAGE_BRAND, tiltFor } from '@/design/brand';
import { cn } from '@/lib/cn';

/** Stage styling exported for older imports; now backed by the brand stage map. */
export const STAGE_STYLES: Record<FestivalStage, { badge: string; bar: string; dot: string }> = {
  'Main Stage': { badge: 'bg-pink text-ink', bar: 'bg-pink', dot: 'bg-pink' },
  'Side Stage': { badge: 'bg-ultramarine text-white', bar: 'bg-ultramarine', dot: 'bg-ultramarine' },
  'Pulse Stage': { badge: 'bg-signal text-ink', bar: 'bg-signal', dot: 'bg-signal' },
};

export function StageChip({ stage, className }: { stage: FestivalStage; className?: string }) {
  const b = STAGE_BRAND[stage];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[6px] px-1.5 py-[3px] text-[11px] leading-none font-extrabold tracking-[0.06em] uppercase ring-[1.5px] ring-ink',
        b.chip,
        className,
      )}
    >
      {stage}
    </span>
  );
}

export interface ArtistCardProps {
  artist: ArtistSet;
  selected: boolean;
  hasConflict: boolean;
  onToggle: (id: string) => void;
}

/**
 * Artist sticker pinned to the lineup road. Tapping slaps it pink with a
 * "NU RATEZ" stamp; overlapping picks get caution tape.
 */
export function ArtistCard({ artist, selected, hasConflict, onToggle }: ArtistCardProps) {
  const reduced = Boolean(useReducedMotion());
  const [scope, animate] = useAnimate<HTMLButtonElement>();
  const firstRender = useRef(true);
  const tilt = tiltFor(artist.id, 1.1);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (reduced || !scope.current) return;
    void animate(
      scope.current,
      selected
        ? { scale: [1, 1.07, 0.96, 1.01, 1], rotate: [tilt, tilt - 2.4, tilt + 0.8, tilt] }
        : { scale: [1, 0.97, 1], rotate: [tilt, tilt + 1, tilt] },
      { duration: selected ? 0.5 : 0.28, ease: 'easeOut' },
    );
  }, [selected, reduced, animate, scope, tilt]);

  return (
    <div className="relative">
      {/* Connector pin from the road to the sticker */}
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1/2 -left-[30px] h-[3px] w-[26px] -translate-y-1/2',
          selected ? 'bg-pink' : 'bg-lane/70',
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1/2 -left-[38px] h-4 w-4 -translate-y-1/2 rounded-full ring-[3px] ring-asphalt',
          selected ? 'bg-pink' : 'bg-paper',
        )}
      />

      <button
        ref={scope}
        type="button"
        id={`artist-card-${artist.id}`}
        data-selected={selected ? 'true' : 'false'}
        data-conflict={hasConflict ? 'true' : 'false'}
        aria-pressed={selected}
        onClick={() => onToggle(artist.id)}
        style={{ rotate: `${tilt}deg` }}
        className={cn(
          'sticker group relative block w-full overflow-hidden text-left transition-colors duration-200 cursor-pointer',
          selected ? 'bg-pink text-ink crackle' : 'bg-paper text-ink hover:bg-white',
        )}
      >
        {selected && hasConflict ? (
          <span aria-hidden="true" className="caution-tape absolute inset-x-0 top-0 h-2" />
        ) : null}

        <span className="flex items-stretch gap-2.5 px-3 py-3.5">
          {/* Time column */}
          <span className="flex w-[56px] shrink-0 flex-col justify-center">
            <span className="font-mono text-[19px] leading-none font-bold tracking-tight tabular-nums">
              {artist.startHHMM}
            </span>
            <span className="mt-1.5 font-mono text-[12px] leading-none font-semibold text-ink/65 tabular-nums">
              → {artist.endHHMM}
            </span>
          </span>

          <span aria-hidden="true" className="w-[2px] shrink-0 rounded-full bg-ink/15" />

          {/* Details */}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <StageChip stage={artist.stage} />
              {artist.isHeadliner ? (
                <span className="inline-flex items-center rounded-[6px] bg-ink px-1.5 py-[3px] text-[11px] leading-none font-extrabold tracking-[0.06em] text-paper uppercase">
                  Headliner
                </span>
              ) : null}
            </span>
            <span className="mt-1.5 line-clamp-2 block text-[17px] leading-tight font-extrabold tracking-[-0.01em] break-words">
              {artist.artistName}
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug font-medium text-ink/70">
              {artist.genre}
            </span>

            {selected && hasConflict ? (
              <span
                data-testid={`conflict-badge-${artist.id}`}
                className="mt-2 inline-flex items-center gap-1 rounded-[6px] bg-signal px-2 py-1 text-[12px] font-bold text-ink ring-[1.5px] ring-ink"
              >
                Suprapunere de program
              </span>
            ) : null}
          </span>

          {/* Toggle state */}
          <span className="flex shrink-0 items-center">
            {selected ? (
              <motion.span
                key="stamp"
                initial={reduced ? false : { scale: 1.8, opacity: 0, rotate: -18 }}
                animate={{ scale: 1, opacity: 1, rotate: -8 }}
                transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 600, damping: 18 }}
                className="stamp text-[12px]"
              >
                Nu ratez
              </motion.span>
            ) : (
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-ink text-paper transition-transform group-hover:scale-105 group-active:scale-95">
                <Plus className="h-5 w-5" strokeWidth={3} />
              </span>
            )}
          </span>
        </span>
      </button>
    </div>
  );
}
