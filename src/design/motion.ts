import { useReducedMotion, type Transition } from 'motion/react';

/** Sticker lands on the paper sheet: overshoot squash, settle. */
export const SLAP: Transition = { type: 'spring', stiffness: 520, damping: 22, mass: 0.9 };

/** Calm UI spring for layout/position (tabs, sheets). */
export const GLIDE: Transition = { type: 'spring', stiffness: 380, damping: 34 };

/** The green arrow driving along a path. */
export const DRIVE: Transition = { duration: 0.78, ease: [0.65, 0, 0.35, 1] };

/** Road-sign swing from its post. */
export const SWING: Transition = { type: 'spring', stiffness: 150, damping: 10, mass: 0.8 };

/** Paper sheet tearing / peeling away with brisk physical snap. */
export const RIP: Transition = { duration: 0.88, ease: [0.22, 1, 0.36, 1] };

/** Mechanical ticket-printer feed for confirmed Route Pass stub. */
export const PRINT_OUT: Transition = { type: 'spring', stiffness: 260, damping: 24, mass: 0.95 };

export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

/**
 * Reduced-motion aware helpers. Every animated component asks this hook
 * for its variant so state changes stay visible without travel.
 */
export function useBrandMotion() {
  const reduced = Boolean(useReducedMotion());
  return {
    reduced,
    slap: reduced ? { duration: 0 } : SLAP,
    glide: reduced ? { duration: 0 } : GLIDE,
    drive: reduced ? { duration: 0 } : DRIVE,
    swing: reduced ? { duration: 0 } : SWING,
    rip: reduced ? { duration: 0 } : RIP,
    printOut: reduced ? { duration: 0 } : PRINT_OUT,
    /** Enter variant for a cardstock sticker being slapped onto the paper zine. */
    slapIn: reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
      : {
          initial: { opacity: 0, scale: 1.09, rotate: -2.5, y: -6 },
          animate: { opacity: 1, scale: 1, rotate: 0, y: 0 },
        },
  };
}
