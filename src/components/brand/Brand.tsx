import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { tiltFor, TONE_CLASSES, type BrandTone } from '@/design/brand';
import { cn } from '@/lib/cn';
import { IconArrowRoute } from './RoadIcons';

/* ----------------------------------------------------------------------------
 * Sticker + sign surface helpers
 * ------------------------------------------------------------------------- */

export function stickerClass(tone: BrandTone = 'paper', opts: { crack?: boolean } = {}): string {
  const t = TONE_CLASSES[tone];
  return cn('sticker', t.face, t.text, opts.crack && tone === 'pink' && 'crackle');
}

export function tiltStyle(seed: string, max = 1.6): CSSProperties {
  return { rotate: `${tiltFor(seed, max)}deg` };
}

export function signClass(tone: BrandTone = 'green'): string {
  return cn('road-sign', `sign-${tone}`);
}

/* ----------------------------------------------------------------------------
 * Bubble lettering (logo-style headline)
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

/** Ultramarine outline + paper die-cut + soft drop, like the logo letters. */
export const BUBBLE_SHADOW = [
  ...ring('#2E33E6', 0.03, 16),
  ...ring('#2E33E6', 0.018, 8),
  ...ring('#FBF8F2', 0.07, 20),
  ...ring('#FBF8F2', 0.052, 12),
  '0 0.12em 0.22em rgb(0 0 0 / 0.55)',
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
  stagger = 0.045,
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
                initial={{ opacity: 0, scale: 0.2, y: '0.35em', rotate: -12 }}
                animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                transition={{
                  type: 'spring',
                  stiffness: 520,
                  damping: 15,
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
  // An invisible in-flow digit keeps the text baseline; the rolling column is
  // absolutely positioned and clipped (clip-path keeps baseline intact).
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
 * Official logo artwork (transparent WebP knocked out of the master JPG)
 * ------------------------------------------------------------------------- */

export const LOGO_ASPECT = 960 / 629;
export const LOGO_SRC = '/brand/setroute-logo-480.webp';
export const LOGO_SRC_2X = '/brand/setroute-logo-960.webp';
export const LOGO_SRCSET = `${LOGO_SRC} 480w, ${LOGO_SRC_2X} 960w`;

export function BrandLogo({
  width = 150,
  className,
  priority = false,
  alt = 'SetRoute',
}: {
  width?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
}) {
  return (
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
      className={cn('block shrink-0 select-none drop-shadow-[0_8px_14px_rgb(0_0_0/0.55)]', className)}
    />
  );
}

/** Header logo (kept under its old name so existing imports stay valid). */
export function LogoSticker({ className, width = 150 }: { className?: string; width?: number }) {
  return <BrandLogo width={width} className={className} priority />;
}

/* ----------------------------------------------------------------------------
 * Lane divider with painted label (time markings on the road)
 * ------------------------------------------------------------------------- */

export function LaneDivider({ label, className }: { label?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      {label ? (
        <span className="shrink-0 font-mono text-[13px] font-bold tracking-[0.08em] text-lane tabular-nums">
          {label}
        </span>
      ) : null}
      <div className="lane-line flex-1" aria-hidden="true" />
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Road progress strip (Lineup → Program → Hartă)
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
      <div className="asphalt-band relative h-12 rounded-full ring-[3px] ring-paper shadow-[0_8px_16px_-8px_rgb(0_0_0/0.7)]">
        {/* dashed lane */}
        <div
          aria-hidden="true"
          className="lane-line absolute top-1/2 right-7 left-7 -translate-y-1/2 opacity-40"
        />
        {/* driven portion */}
        <motion.div
          aria-hidden="true"
          className="absolute top-1/2 left-7 h-[5px] -translate-y-1/2 rounded-full bg-arrow"
          initial={false}
          animate={{ width: `calc((100% - 3.5rem) * ${pct / 100})` }}
          transition={reduced ? { duration: 0 } : { duration: 0.7, ease: [0.65, 0, 0.35, 1] }}
        />
        <ol className="absolute inset-0 flex items-center justify-between px-2">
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
                    'relative inline-flex h-9 min-w-[44px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold transition-colors',
                    active
                      ? 'bg-arrow text-ink'
                      : done
                        ? 'bg-paper text-ink hover:bg-white cursor-pointer'
                        : step.enabled
                          ? 'bg-asphalt-high text-lane hover:bg-[#38383c] cursor-pointer'
                          : 'bg-asphalt-high text-ink-3 cursor-not-allowed',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px]',
                      active ? 'bg-ink text-arrow' : done ? 'bg-arrow text-ink' : 'bg-asphalt text-lane',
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
 * Road wipe page transition: an asphalt band sweeps up the screen while the
 * green arrow drives through it; the next screen rolls in behind.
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
          transition={{ duration: 0.82, times: [0, 0.45, 1], ease: [0.65, 0, 0.35, 1] }}
        >
          <div className="asphalt-band absolute inset-0" />
          <div className="absolute inset-y-0 left-[12%] w-[3px] bg-lane/80" />
          <div className="absolute inset-y-0 right-[12%] w-[3px] bg-lane/80" />
          <div className="lane-line-v anim-lane-scroll absolute inset-y-0 left-1/2 -translate-x-1/2 opacity-70" />
          <motion.div
            className="absolute left-1/2 -translate-x-1/2 text-arrow"
            initial={{ top: '110%' }}
            animate={{ top: '-20%' }}
            transition={{ duration: 0.82, ease: [0.65, 0, 0.35, 1] }}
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
