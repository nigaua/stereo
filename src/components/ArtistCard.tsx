import { useEffect, useRef, useState } from 'react';
import { motion, useAnimate, useReducedMotion } from 'motion/react';
import { Plus } from 'lucide-react';
import type { ArtistSet, FestivalStage } from '@/data/mockLineup';
import { STAGE_BRAND, tiltFor } from '@/design/brand';
import { PaperBurst } from '@/components/brand/PaperEffects';
import { cn } from '@/lib/cn';

/** Stage styling exported for older imports; now backed by the strict 5-ink brand map. */
export const STAGE_STYLES: Record<FestivalStage, { badge: string; bar: string; dot: string }> = {
  'Main Stage': { badge: 'bg-pink text-ink', bar: 'bg-pink', dot: 'bg-pink' },
  'Side Stage': { badge: 'bg-ultramarine text-paper', bar: 'bg-ultramarine', dot: 'bg-ultramarine' },
  'Pulse Stage': { badge: 'bg-ink text-paper', bar: 'bg-ink', dot: 'bg-ink' },
};

export function StageChip({ stage, className }: { stage: FestivalStage; className?: string }) {
  const b = STAGE_BRAND[stage];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[5px] px-1.5 py-[3px] text-[11px] leading-none font-extrabold tracking-[0.06em] uppercase ring-[1.5px] ring-ink',
        b.chip,
        className,
      )}
    >
      {stage === 'Pulse Stage' ? (
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-pink" />
      ) : null}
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
 * Perforated concert ticket stub pinned to the halftone road spine.
 * Tapping slaps creased hot-pink poster paper, slams an ultramarine rubber stamp
 * ("NU RATEZ"), and pops a cut-paper punch confetti burst.
 */
export function ArtistCard({ artist, selected, hasConflict, onToggle }: ArtistCardProps) {
  const reduced = Boolean(useReducedMotion());
  const [scope, animate] = useAnimate<HTMLButtonElement>();
  const [burstCount, setBurstCount] = useState(0);
  const firstRender = useRef(true);
  const tilt = tiltFor(artist.id, 1.0);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (selected) {
      setBurstCount((c) => c + 1);
    }
    if (reduced || !scope.current) return;
    void animate(
      scope.current,
      selected
        ? { scale: [1, 1.06, 0.96, 1.01, 1], rotate: [tilt, tilt - 2.2, tilt + 0.7, tilt] }
        : { scale: [1, 0.97, 1], rotate: [tilt, tilt + 1, tilt] },
      { duration: selected ? 0.48 : 0.26, ease: 'easeOut' },
    );
  }, [selected, reduced, animate, scope, tilt]);

  return (
    <div className="relative">
      {/* Connector pin from the halftone road spine to the ticket stub */}
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1/2 -left-[30px] h-[3px] w-[26px] -translate-y-1/2',
          selected ? 'bg-pink' : 'bg-ink/60',
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1/2 -left-[38px] h-4 w-4 -translate-y-1/2 rounded-full border-2 border-ink ring-[3px] ring-paper-bg',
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
          'ticket-stub group relative block w-full text-left transition-colors duration-200 cursor-pointer',
          selected ? 'bg-pink text-ink crackle' : 'bg-paper text-ink hover:bg-white',
        )}
      >
        {selected && hasConflict ? (
          <span aria-hidden="true" className="caution-tape absolute inset-x-0 top-0 h-2 rounded-t-[12px]" />
        ) : null}

        {/* Perforation semicircular punch notches aligned with the time-stub seam */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-[8px] left-[66px] z-10 h-3.5 w-3.5 rounded-full border-2 border-ink bg-paper-bg"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[8px] left-[66px] z-10 h-3.5 w-3.5 rounded-full border-2 border-ink bg-paper-bg"
        />

        <span className="flex items-stretch gap-3 px-3 py-3.5">
          {/* Left time stub */}
          <span className="flex w-[56px] shrink-0 flex-col justify-center">
            <span className="font-mono text-[19px] leading-none font-bold tracking-tight tabular-nums">
              {artist.startHHMM}
            </span>
            <span
              className={cn(
                'mt-1.5 font-mono text-[12px] leading-none font-semibold tabular-nums',
                selected ? 'text-ink/75' : 'text-ink-2',
              )}
            >
              → {artist.endHHMM}
            </span>
          </span>

          {/* Vertical dashed perforation tear seam */}
          <span
            aria-hidden="true"
            className="w-0 shrink-0 border-l-2 border-dashed border-ink/30"
          />

          {/* Ticket details */}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <StageChip stage={artist.stage} />
              {artist.isHeadliner ? (
                <span className="inline-flex items-center rounded-[5px] border-[1.5px] border-ink bg-paper px-1.5 py-[3px] font-mono text-[10px] leading-none font-bold tracking-[0.06em] text-ink uppercase">
                  Headliner
                </span>
              ) : null}
            </span>
            <span className="mt-1.5 line-clamp-2 block text-[17px] leading-tight font-extrabold tracking-[-0.01em] break-words">
              {artist.artistName}
            </span>
            <span
              className={cn(
                'mt-0.5 line-clamp-2 block text-[13px] leading-snug font-medium',
                selected ? 'text-ink/80' : 'text-ink-2',
              )}
            >
              {artist.genre}
            </span>

            {selected && hasConflict ? (
              <span
                data-testid={`conflict-badge-${artist.id}`}
                className="mt-2 inline-flex items-center gap-1 rounded-[6px] border-[1.5px] border-ink bg-paper px-2 py-0.5 font-mono text-[11px] font-bold text-pink-deep"
              >
                Suprapunere de program
              </span>
            ) : null}
          </span>

          {/* Rubber stamp + paper confetti burst */}
          <span className="relative flex shrink-0 items-center">
            <PaperBurst trigger={burstCount} />
            {selected ? (
              <motion.span
                key="stamp"
                initial={reduced ? false : { scale: 1.85, opacity: 0, rotate: -20 }}
                animate={{ scale: 1, opacity: 1, rotate: -8 }}
                transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 620, damping: 18 }}
                className="stamp text-[11px]"
              >
                Nu ratez
              </motion.span>
            ) : (
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink bg-paper-bg text-ink transition-transform group-hover:scale-105 group-hover:bg-arrow group-active:scale-95">
                <Plus className="h-5 w-5" strokeWidth={3} />
              </span>
            )}
          </span>
        </span>
      </button>
    </div>
  );
}
