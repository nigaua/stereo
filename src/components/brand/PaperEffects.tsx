import { useRef, type ReactNode, type RefObject } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { cn } from '@/lib/cn';

/* ----------------------------------------------------------------------------
 * Organic jagged torn-paper polygons (matching real hand-ripped Risograph cardstock)
 * ------------------------------------------------------------------------- */

/** Outer white torn-fiber silhouette — Variant A (Fan QR / left scrap). */
export const TORN_OUTER_LEFT =
  'polygon(2% 1.2%, 9% 0.2%, 17% 1.5%, 26% 0.4%, 35% 1.6%, 45% 0.3%, 55% 1.4%, 64% 0.2%, 74% 1.5%, 83% 0.4%, 92% 1.3%, 98.4% 0.6%, 99.6% 7%, 98.5% 15%, 99.8% 24%, 98.6% 34%, 99.7% 44%, 98.4% 55%, 99.6% 66%, 98.3% 76%, 99.5% 86%, 98.4% 94%, 97.6% 99.1%, 89% 98.2%, 80% 99.6%, 70% 98.4%, 60% 99.7%, 50% 98.5%, 40% 99.6%, 30% 98.3%, 20% 99.5%, 10% 98.4%, 2.4% 99.2%, 0.6% 91%, 1.8% 81%, 0.4% 70%, 1.6% 59%, 0.5% 48%, 1.7% 37%, 0.4% 26%, 1.6% 16%, 0.5% 7%)';

/** Inner printed face inset ~5px inside TORN_OUTER_LEFT so raw white fibers rim the edge. */
export const TORN_INNER_LEFT =
  'polygon(3.2% 2.3%, 10% 1.4%, 18% 2.5%, 27% 1.5%, 36% 2.6%, 46% 1.4%, 56% 2.4%, 65% 1.3%, 75% 2.5%, 84% 1.5%, 92% 2.3%, 97.1% 1.8%, 98.3% 8%, 97.2% 16%, 98.4% 25%, 97.3% 35%, 98.3% 45%, 97.1% 56%, 98.2% 67%, 97% 77%, 98.1% 87%, 97.1% 94%, 96.4% 97.9%, 88% 97%, 79% 98.3%, 69% 97.2%, 59% 98.4%, 49% 97.3%, 39% 98.3%, 29% 97.1%, 19% 98.2%, 10% 97.2%, 3.6% 98%, 1.9% 90%, 3.1% 80%, 1.8% 69%, 3% 58%, 1.9% 47%, 3% 36%, 1.8% 25%, 2.9% 15%, 1.9% 8%)';

/** Outer white torn-fiber silhouette — Variant B (Staff QR / right scrap, unique edge rhythm). */
export const TORN_OUTER_RIGHT =
  'polygon(1.6% 0.6%, 11% 1.6%, 20% 0.3%, 31% 1.5%, 41% 0.2%, 52% 1.6%, 62% 0.4%, 72% 1.5%, 82% 0.3%, 91% 1.4%, 98.2% 0.8%, 99.4% 9%, 98.2% 19%, 99.6% 29%, 98.3% 40%, 99.5% 51%, 98.4% 62%, 99.7% 73%, 98.4% 84%, 99.4% 93%, 97.8% 99.2%, 88% 98.4%, 77% 99.7%, 66% 98.3%, 55% 99.6%, 44% 98.4%, 33% 99.5%, 22% 98.2%, 12% 99.4%, 2.2% 98.5%, 0.7% 89%, 1.9% 78%, 0.5% 67%, 1.7% 55%, 0.4% 43%, 1.6% 32%, 0.5% 21%, 1.7% 11%)';

/** Inner printed face inset inside TORN_OUTER_RIGHT. */
export const TORN_INNER_RIGHT =
  'polygon(2.9% 1.8%, 12% 2.6%, 21% 1.4%, 32% 2.5%, 42% 1.3%, 53% 2.6%, 63% 1.5%, 73% 2.5%, 83% 1.4%, 91% 2.4%, 96.9% 2%, 98.1% 10%, 96.9% 20%, 98.2% 30%, 97% 41%, 98.2% 52%, 97.1% 63%, 98.3% 74%, 97.1% 85%, 98.1% 93%, 96.6% 98%, 87% 97.2%, 76% 98.4%, 65% 97.1%, 54% 98.3%, 43% 97.2%, 32% 98.2%, 21% 97%, 12% 98.1%, 3.4% 97.3%, 2% 88%, 3.2% 77%, 1.9% 66%, 3% 54%, 1.8% 42%, 3% 31%, 1.9% 20%, 3% 11%)';

/** Jagged center-rip split polygons for the full-screen /qr intro tear-away sheet. */
export const CENTER_RIP_LEFT =
  'polygon(0% 0%, 50.8% 0%, 49.1% 6%, 51.3% 12%, 48.8% 19%, 51.4% 25%, 49.0% 32%, 51.2% 39%, 48.7% 46%, 51.5% 53%, 49.1% 60%, 51.2% 67%, 48.8% 74%, 51.4% 81%, 49.2% 88%, 51.1% 94%, 49.6% 100%, 0% 100%)';

export const CENTER_RIP_RIGHT =
  'polygon(50.8% 0%, 100% 0%, 100% 100%, 49.6% 100%, 51.1% 94%, 49.2% 88%, 51.4% 81%, 48.8% 74%, 51.2% 67%, 49.1% 60%, 51.5% 53%, 48.7% 46%, 51.2% 39%, 49.0% 32%, 51.4% 25%, 48.8% 19%, 51.3% 12%, 49.1% 6%)';

/* ----------------------------------------------------------------------------
 * Semi-translucent masking tape strip
 * ------------------------------------------------------------------------- */

export function MaskingTape({
  className,
  rotate = -6,
  delay = 0,
  animateIn = false,
}: {
  className?: string;
  rotate?: number;
  delay?: number;
  animateIn?: boolean;
}) {
  const reduced = Boolean(useReducedMotion());
  const shouldAnim = animateIn && !reduced;

  return (
    <motion.span
      aria-hidden="true"
      initial={shouldAnim ? { opacity: 0, scale: 1.25, y: -12, rotate: rotate * 1.6 } : false}
      animate={{ opacity: 1, scale: 1, y: 0, rotate }}
      transition={shouldAnim ? { type: 'spring', stiffness: 460, damping: 24, delay } : { duration: 0 }}
      className={cn('tape-strip pointer-events-none block h-6 w-20', className)}
    />
  );
}

/* ----------------------------------------------------------------------------
 * Hand-ripped paper piece card (layered white torn fiber backing + printed face)
 * ------------------------------------------------------------------------- */

export interface RippedPaperCardProps {
  variant: 'left' | 'right';
  tone: 'pink' | 'blue' | 'paper';
  children: ReactNode;
  className?: string;
  interactiveTilt?: boolean;
  taped?: boolean;
  tapeDelay?: number;
  animateTape?: boolean;
}

export function RippedPaperCard({
  variant,
  tone,
  children,
  className,
  interactiveTilt = false,
  taped = true,
  tapeDelay = 0,
  animateTape = false,
}: RippedPaperCardProps) {
  const reduced = Boolean(useReducedMotion());
  const outerClip = variant === 'left' ? TORN_OUTER_LEFT : TORN_OUTER_RIGHT;
  const innerClip = variant === 'left' ? TORN_INNER_LEFT : TORN_INNER_RIGHT;
  const cardRef = useRef<HTMLDivElement | null>(null);

  const rawRx = useMotionValue(0);
  const rawRy = useMotionValue(0);
  const rx = useSpring(rawRx, { stiffness: 260, damping: 24 });
  const ry = useSpring(rawRy, { stiffness: 260, damping: 24 });

  const canTilt = interactiveTilt && !reduced;

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canTilt || e.pointerType !== 'mouse' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rawRx.set(-py * 5.5);
    rawRy.set(px * 6.5);
  };

  const handleLeave = () => {
    rawRx.set(0);
    rawRy.set(0);
  };

  return (
    <motion.div
      ref={cardRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={
        canTilt
          ? {
              rotateX: rx,
              rotateY: ry,
              transformPerspective: 950,
              filter:
                'drop-shadow(0 3px 4px rgb(20 20 20 / 0.14)) drop-shadow(0 16px 26px rgb(46 51 230 / 0.16))',
            }
          : {
              filter:
                'drop-shadow(0 3px 4px rgb(20 20 20 / 0.14)) drop-shadow(0 14px 24px rgb(20 20 20 / 0.2))',
            }
      }
      className={cn('relative', className)}
    >
      {/* Masking tape strips pinning the ripped scrap onto the paper wall */}
      {taped ? (
        <>
          <MaskingTape
            rotate={variant === 'left' ? -11 : 10}
            delay={tapeDelay}
            animateIn={animateTape}
            className="absolute -top-2.5 left-6 z-20 w-24"
          />
          <MaskingTape
            rotate={variant === 'left' ? 8 : -9}
            delay={tapeDelay + 0.08}
            animateIn={animateTape}
            className="absolute -top-2 right-7 z-20 w-20"
          />
        </>
      ) : null}

      {/* Raw white torn paper fiber backing */}
      <div
        className="relative bg-paper p-[7px] sm:p-[9px]"
        style={{ clipPath: outerClip }}
      >
        {/* Subtle dark ink rim along the torn edge */}
        <div
          className={cn(
            'relative overflow-hidden px-5 pt-7 pb-6 sm:px-6',
            tone === 'pink' && 'bg-pink text-ink crackle',
            tone === 'blue' && 'bg-ultramarine text-paper halftone-overlay',
            tone === 'paper' && 'bg-paper text-ink',
          )}
          style={{ clipPath: innerClip }}
        >
          {/* Decorative paper fold crease running lightly across the scrap */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                variant === 'left'
                  ? 'linear-gradient(154deg, transparent 48%, rgb(255 253 248 / 0.6) 48.6%, rgb(20 20 20 / 0.24) 49.4%, transparent 50.5%)'
                  : 'linear-gradient(28deg, transparent 44%, rgb(255 253 248 / 0.55) 44.6%, rgb(20 20 20 / 0.25) 45.4%, transparent 46.5%)',
            }}
          />
          <div className="relative z-10">{children}</div>
        </div>
      </div>
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------
 * Cut-paper punch confetti burst (GPU transform + opacity, zero layout shift)
 * ------------------------------------------------------------------------- */

const BURST_SHAPES = [
  { x: -46, y: -38, r: -42, color: 'bg-arrow', shape: 'tri' },
  { x: 48, y: -34, r: 35, color: 'bg-ultramarine', shape: 'dot' },
  { x: -32, y: -56, r: 28, color: 'bg-pink', shape: 'sq' },
  { x: 24, y: -58, r: -26, color: 'bg-paper', shape: 'sq' },
  { x: -58, y: -6, r: -65, color: 'bg-ultramarine', shape: 'sq' },
  { x: 56, y: -4, r: 58, color: 'bg-arrow', shape: 'tri' },
  { x: -38, y: 26, r: 44, color: 'bg-pink', shape: 'dot' },
  { x: 40, y: 28, r: -52, color: 'bg-ink', shape: 'sq' },
  { x: 0, y: -64, r: 18, color: 'bg-arrow', shape: 'dot' },
  { x: -16, y: 34, r: -30, color: 'bg-paper', shape: 'tri' },
] as const;

export function PaperBurst({
  trigger,
  className,
}: {
  trigger: number;
  className?: string;
}) {
  const reduced = Boolean(useReducedMotion());
  if (reduced || trigger <= 0) return null;

  return (
    <AnimatePresence>
      <span
        key={trigger}
        aria-hidden="true"
        className={cn('pointer-events-none absolute inset-0 overflow-visible', className)}
      >
        {BURST_SHAPES.map((p, idx) => (
          <motion.span
            key={idx}
            initial={{ x: 0, y: 0, scale: 0.3, rotate: 0, opacity: 1 }}
            animate={{ x: p.x, y: p.y, scale: [0.4, 1.15, 0.85], rotate: p.r, opacity: [1, 1, 0] }}
            transition={{
              duration: 0.58,
              delay: (idx % 3) * 0.025,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={cn(
              'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border border-ink/80',
              p.color,
              p.shape === 'dot' && 'h-2.5 w-2.5 rounded-full',
              p.shape === 'sq' && 'h-2.5 w-2.5 rounded-[2px]',
              p.shape === 'tri' && 'h-3 w-3',
            )}
            style={
              p.shape === 'tri'
                ? { clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)', border: 'none' }
                : undefined
            }
          />
        ))}
      </span>
    </AnimatePresence>
  );
}

/* ----------------------------------------------------------------------------
 * Scroll-driven green route arrow riding down the vertical halftone road spine
 * ------------------------------------------------------------------------- */

export function ScrollRoadArrow({
  containerRef,
}: {
  containerRef: RefObject<HTMLElement | null>;
}) {
  const reduced = Boolean(useReducedMotion());
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 25%', 'end 75%'],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 30,
    restDelta: 0.002,
  });
  const topPercent = useTransform(smoothProgress, [0, 1], ['2%', '95%']);

  if (reduced) return null;

  return (
    <motion.div
      aria-hidden="true"
      style={{ top: topPercent }}
      className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-ink bg-arrow text-ink shadow-[0_2px_8px_rgb(20_20_20/0.35)]">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path
            d="M8 2.5V13M4 9.5L8 13.5L12 9.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------
 * Single printed paper festival wristband / tear-strip ticker (max 1 per page)
 * ------------------------------------------------------------------------- */

const TICKER_ITEMS = [
  'NIBIRU FESTIVAL',
  '16:00 – 03:00',
  'ZERO COZI RATATE',
  'HARTA 3D LIVE',
  'SETROUTE ZINE',
];

export function PaperTicker({ className }: { className?: string }) {
  const chunk = (
    <span className="flex shrink-0 items-center gap-5 pr-5">
      {TICKER_ITEMS.map((item, idx) => (
        <span key={item} className="inline-flex items-center gap-5 whitespace-nowrap">
          <span className="font-mono text-[11px] font-bold tracking-[0.14em] uppercase">
            {item}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'inline-block h-2 w-2 rounded-full',
              idx % 3 === 0 ? 'bg-pink' : idx % 3 === 1 ? 'bg-arrow' : 'bg-ultramarine',
            )}
          />
        </span>
      ))}
    </span>
  );

  return (
    <div
      aria-hidden="true"
      className={cn(
        'overflow-hidden border-y-2 border-ink bg-paper py-1.5 text-ink',
        className,
      )}
    >
      <div className="anim-ticker flex w-max">
        {chunk}
        {chunk}
      </div>
    </div>
  );
}
