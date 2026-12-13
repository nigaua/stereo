import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { tiltFor, TONE_CLASSES, type BrandTone } from '@/design/brand';
import { cn } from '@/lib/cn';
import { IconArrowRoute } from './RoadIcons';
import { PaperBurst } from './PaperEffects';

/* ----------------------------------------------------------------------------
 * Sticker + sign surface helpers
 * ------------------------------------------------------------------------- */

export function stickerClass(tone: BrandTone = 'paper', opts: { crack?: boolean } = {}): string {
  const t = TONE_CLASSES[tone];
  return cn('sticker', t.face, t.text, opts.crack && tone === 'pink' && 'crackle');
}

export function tiltStyle(seed: string, max = 1.4): CSSProperties {
  return { rotate: `${tiltFor(seed, max)}deg` };
}

export function signClass(tone: BrandTone = 'green'): string {
  return cn('road-sign', `sign-${tone}`);
}

/* ----------------------------------------------------------------------------
 * Bubble lettering (logo-style headline tuned for sunlit paper zine)
 * ------------------------------------------------------------------------- */

function ring(color: string, radiusEm: number, steps: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push(
      `${(Math.cos(a) * radiusEm).toFixed(3)}em ${(Math.sin(a) * radiusEm).toFixed(3)}em 0 ${color}`,
    );
  }
  return out;
}

/** Ultramarine outline + crisp white cut-paper rim + soft ink offset shadow for light paper. */
export const BUBBLE_SHADOW = [
  ...ring('#2E33E6', 0.032, 16),
  ...ring('#2E33E6', 0.018, 8),
  ...ring('#FFFDF8', 0.072, 20),
  ...ring('#FFFDF8', 0.054, 12),
  '0 0.08em 0.14em rgb(20 20 20 / 0.24)',
].join(', ');

export interface BubbleTextProps {
  children: string;
  as?: 'h1' | 'h2' | 'p' | 'span';
  className?: string;
  /** Pop letters in one by one. */
  animate?: boolean;
  delay?: number;
  stagger?: number;
  id?: string;
}

export function BubbleText({
  children,
  as = 'h1',
  className,
  animate = false,
  delay = 0,
  stagger = 0.042,
  id,
}: BubbleTextProps) {
  const reduced = Boolean(useReducedMotion());
  const Tag = as;
  const style: CSSProperties = { textShadow: BUBBLE_SHADOW };

  if (!animate || reduced) {
    return (
      <Tag id={id} className={cn('font-display text-pink', className)} style={style}>
        {children}
      </Tag>
    );
  }

  const words = children.split(' ');
  let letterIndex = 0;
  return (
    <Tag id={id} className={cn('font-display text-pink', className)} aria-label={children}>
      {words.map((word, wi) => (
        <span key={`${word}-${wi}`} aria-hidden="true" className="inline-block whitespace-nowrap">
          {word.split('').map((ch, ci) => {
            const i = letterIndex++;
            return (
              <motion.span
                key={`${ch}-${ci}`}
                className="inline-block"
                style={style}
                initial={{ opacity: 0, scale: 0.25, y: '0.32em', rotate: -10 }}
                animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                transition={{
                  type: 'spring',
                  stiffness: 520,
                  damping: 16,
                  delay: delay + i * stagger,
                }}
              >
                {ch}
              </motion.span>
            );
          })}
          {wi < words.length - 1 ? <span className="inline-block w-[0.28em]" /> : null}
        </span>
      ))}
    </Tag>
  );
}

/* ----------------------------------------------------------------------------
 * Flip / odometer number
 * ------------------------------------------------------------------------- */

function Digit({ d }: { d: number }) {
  return (
    <span aria-hidden="true" className="relative inline-block" style={{ clipPath: 'inset(0)' }}>
      <span className="invisible">{d}</span>
      <span
        className="absolute top-0 left-0 flex w-full flex-col transition-transform duration-[460ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
        style={{ transform: `translateY(-${d * 10}%)` }}
      >
        {Array.from({ length: 10 }, (_, n) => (
          <span key={n} className="block text-center">
            {n}
          </span>
        ))}
      </span>
    </span>
  );
}

export interface FlipNumberProps {
  value: number | string;
  className?: string;
}

/** Odometer digits that roll to the new value; screen readers get the plain value. */
export function FlipNumber({ value, className }: FlipNumberProps) {
  const str = String(value);
  const chars = str.split('');
  return (
    <span className={cn('inline font-mono tabular-nums whitespace-nowrap', className)}>
      <span className="sr-only">{str}</span>
      {chars.map((ch, i) => {
        const keyFromRight = chars.length - i;
        return /\d/.test(ch) ? (
          <Digit key={`d-${keyFromRight}`} d={Number(ch)} />
        ) : (
          <span key={`c-${keyFromRight}-${ch}`} aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

/* ----------------------------------------------------------------------------
 * Official logo artwork (clean transparent WebP extracted from white-ground master)
 * ------------------------------------------------------------------------- */

export const LOGO_ASPECT = 960 / 631;
export const LOGO_SRC = '/brand/setroute-logo-480.webp';
export const LOGO_SRC_2X = '/brand/setroute-logo-960.webp';
export const LOGO_SRCSET = `${LOGO_SRC} 480w, ${LOGO_SRC_2X} 960w`;

export function BrandLogo({
  width = 150,
  className,
  priority = false,
  alt = 'SetRoute',
  interactive = false,
}: {
  width?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
  interactive?: boolean;
}) {
  const reduced = Boolean(useReducedMotion());
  const [popCount, setPopCount] = useState(0);

  const img = (
    <img
      src={LOGO_SRC}
      srcSet={LOGO_SRCSET}
      sizes={`${width}px`}
      width={width}
      height={Math.round(width / LOGO_ASPECT)}
      alt={alt}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      draggable={false}
      className={cn(
        'block shrink-0 select-none drop-shadow-[0_4px_10px_rgb(20_20_20/0.18)]',
        className,
      )}
    />
  );

  if (!interactive) return img;

  return (
    <motion.button
      type="button"
      aria-label="SetRoute"
      onClick={() => setPopCount((c) => c + 1)}
      animate={
        popCount > 0 && !reduced
          ? { rotate: [0, -5, 4, -1.5, 0], scale: [1, 1.07, 0.96, 1] }
          : undefined
      }
      transition={{ duration: 0.45, ease: 'easeOut' }}
      className="relative inline-flex shrink-0 cursor-pointer items-center border-0 bg-transparent p-0"
    >
      {img}
      <PaperBurst trigger={popCount} />
    </motion.button>
  );
}

/** Header logo with subtle interactive paper-jiggle Easter egg on tap. */
export function LogoSticker({ className, width = 150 }: { className?: string; width?: number }) {
  return <BrandLogo width={width} className={className} priority interactive />;
}

/* ----------------------------------------------------------------------------
 * Lane divider with printed ink milepost badge
 * ------------------------------------------------------------------------- */

export function LaneDivider({ label, className }: { label?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      {label ? (
        <span className="inline-flex shrink-0 items-center rounded-[6px] border-2 border-ink bg-paper px-2 py-0.5 font-mono text-[12px] font-bold tracking-[0.06em] text-ink tabular-nums shadow-[0_2px_5px_rgb(20_20_20/0.12)]">
          {label}
        </span>
      ) : null}
      <div className="lane-line flex-1" aria-hidden="true" />
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Road progress strip (Lineup → Program → Hartă) on sunlit paper
 * ------------------------------------------------------------------------- */

export interface RoadProgressStep {
  id: string;
  label: string;
  enabled: boolean;
  onSelect: () => void;
}

export function RoadProgress({ steps, current }: { steps: RoadProgressStep[]; current: number }) {
  const reduced = Boolean(useReducedMotion());
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 0;

  return (
    <nav aria-label="Pașii tăi" className="relative">
      <div className="asphalt-band relative h-12 rounded-full border-2 border-ink shadow-[0_0_0_3px_var(--color-paper),0_8px_16px_-8px_rgb(20_20_20/0.32)]">
        {/* dashed white lane */}
        <div
          aria-hidden="true"
          className="lane-line-light absolute top-1/2 right-7 left-7 -translate-y-1/2 opacity-50"
        />
        {/* driven green arrow line */}
        <motion.div
          aria-hidden="true"
          className="absolute top-1/2 left-7 h-[5px] -translate-y-1/2 rounded-full bg-arrow"
          initial={false}
          animate={{ width: `calc((100% - 3.5rem) * ${pct / 100})` }}
          transition={reduced ? { duration: 0 } : { duration: 0.65, ease: [0.65, 0, 0.35, 1] }}
        />
        <ol className="absolute inset-0 flex items-center justify-between px-1.5">
          {steps.map((step, idx) => {
            const done = idx < current;
            const active = idx === current;
            return (
              <li key={step.id} className="relative">
                <button
                  type="button"
                  id={`road-step-${step.id}`}
                  disabled={!step.enabled}
                  aria-current={active ? 'step' : undefined}
                  onClick={step.onSelect}
                  className={cn(
                    'relative inline-flex h-9 min-w-[44px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-extrabold transition-colors',
                    active
                      ? 'bg-arrow text-ink ring-[1.5px] ring-ink'
                      : done
                        ? 'bg-paper text-ink hover:bg-white cursor-pointer'
                        : step.enabled
                          ? 'bg-asphalt-high text-paper hover:bg-asphalt-raised cursor-pointer'
                          : 'bg-asphalt-high/85 text-paper/45 cursor-not-allowed',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-bold',
                      active
                        ? 'bg-ink text-arrow'
                        : done
                          ? 'bg-ultramarine text-paper'
                          : 'bg-ink text-paper',
                    )}
                  >
                    {done ? '✓' : idx + 1}
                  </span>
                  <span>{step.label}</span>
                  {active ? (
                    <motion.span
                      layoutId="road-progress-arrow"
                      transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30 }}
                      className="-mr-0.5"
                    >
                      <IconArrowRoute size={14} />
                    </motion.span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

/* ----------------------------------------------------------------------------
 * Torn-paper + halftone road wipe transition between steps
 * ------------------------------------------------------------------------- */

export function RoadWipe({ trigger }: { trigger: string }) {
  const reduced = Boolean(useReducedMotion());
  const first = useRef(true);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setRun((r) => r + 1);
  }, [trigger]);

  if (reduced) return null;

  return (
    <AnimatePresence>
      {run > 0 ? (
        <motion.div
          key={run}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
          initial={{ clipPath: 'inset(100% 0% 0% 0%)' }}
          animate={{
            clipPath: ['inset(100% 0% 0% 0%)', 'inset(0% 0% 0% 0%)', 'inset(0% 0% 100% 0%)'],
          }}
          transition={{ duration: 0.72, times: [0, 0.44, 1], ease: [0.65, 0, 0.35, 1] }}
        >
          {/* Sunlit paper sheet backing */}
          <div className="absolute inset-0 bg-paper-bg" />
          {/* Bold central halftone road strip printed on the sweeping sheet */}
          <div className="road-spine absolute inset-y-0 left-1/2 w-24 -translate-x-1/2" />
          {/* Hot-pink & ultramarine zine print registration edges */}
          <div className="absolute inset-y-0 left-[10%] w-[3px] bg-pink/60" />
          <div className="absolute inset-y-0 right-[10%] w-[3px] bg-ultramarine/60" />
          {/* Driving green arrow shooting up the halftone road */}
          <motion.div
            className="absolute left-1/2 -translate-x-1/2 text-arrow drop-shadow-[0_4px_0_#141414]"
            initial={{ top: '108%' }}
            animate={{ top: '-22%' }}
            transition={{ duration: 0.72, ease: [0.65, 0, 0.35, 1] }}
          >
            <svg width="64" height="120" viewBox="0 0 64 120" fill="none">
              <path d="M32 120V24" stroke="currentColor" strokeWidth="12" strokeLinecap="round" />
              <path d="M8 34L32 6l24 28" stroke="currentColor" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
