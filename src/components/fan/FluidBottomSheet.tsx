import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { cn } from '@/lib/cn';

export type SheetSnap = 'peek' | 'half' | 'expanded';

export interface FluidBottomSheetProps {
  snap: SheetSnap;
  onSnapChange: (next: SheetSnap) => void;
  header?: ReactNode;
  children: ReactNode;
}

const SNAP_RATIOS: Record<SheetSnap, number> = {
  expanded: 0.11, // top offset = 11% of viewport height (89% visible)
  half: 0.44,     // top offset = 44% of viewport height (56% visible)
  peek: 0.74,     // top offset = 74% of viewport height (26% visible)
};

function getSnapPixels(snap: SheetSnap): number {
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  return Math.round(vh * SNAP_RATIOS[snap]);
}

/** Apple momentum projection helper (Designing Fluid Interfaces, WWDC 2018) */
function projectEndpoint(currentY: number, velocityPxPerSec: number): number {
  const decelerationRate = 0.996;
  return currentY + ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

export function FluidBottomSheet({
  snap,
  onSnapChange,
  header,
  children,
}: FluidBottomSheetProps) {
  const y = useMotionValue(getSnapPixels(snap));
  const dragStateRef = useRef<{
    active: boolean;
    startPointerY: number;
    startSheetY: number;
    samples: Array<{ y: number; t: number }>;
    moved: boolean;
  }>({
    active: false,
    startPointerY: 0,
    startSheetY: 0,
    samples: [],
    moved: false,
  });

  // Animate smoothly with critically damped spring when `snap` prop updates
  useEffect(() => {
    const target = getSnapPixels(snap);
    const controls = animate(y, target, {
      type: 'spring',
      bounce: 0,
      duration: 0.36,
    });
    return () => controls.stop();
  }, [snap, y]);

  useEffect(() => {
    const onResize = () => {
      y.set(getSnapPixels(snap));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [snap, y]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startPointerY: e.clientY,
      startSheetY: y.get(),
      samples: [{ y: e.clientY, t: performance.now() }],
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    const delta = e.clientY - st.startPointerY;
    if (Math.abs(delta) > 5) {
      st.moved = true;
    }

    const minTop = getSnapPixels('expanded');
    const maxTop = getSnapPixels('peek');
    let nextY = st.startSheetY + delta;

    // Soft rubber-banding past bounds (Apple Design §9)
    if (nextY < minTop) {
      const over = minTop - nextY;
      nextY = minTop - over * 0.25;
    } else if (nextY > maxTop) {
      const over = nextY - maxTop;
      nextY = maxTop + over * 0.25;
    }

    y.set(nextY);
    const now = performance.now();
    st.samples.push({ y: e.clientY, t: now });
    st.samples = st.samples.filter((s) => now - s.t <= 90);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    st.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    // Simple tap on grabber cycles cleanly
    if (!st.moved) {
      const next: SheetSnap =
        snap === 'peek' ? 'half' : snap === 'half' ? 'expanded' : 'half';
      onSnapChange(next);
      return;
    }

    let velocityPxPerSec = 0;
    if (st.samples.length >= 2) {
      const first = st.samples[0];
      const last = st.samples[st.samples.length - 1];
      const dt = Math.max(1, last.t - first.t);
      velocityPxPerSec = ((last.y - first.y) / dt) * 1000;
    }

    const projected = projectEndpoint(y.get(), velocityPxPerSec);
    const candidates: SheetSnap[] = ['expanded', 'half', 'peek'];
    let bestSnap: SheetSnap = snap;
    let bestDist = Infinity;

    for (const candidate of candidates) {
      const dist = Math.abs(projected - getSnapPixels(candidate));
      if (dist < bestDist) {
        bestDist = dist;
        bestSnap = candidate;
      }
    }

    onSnapChange(bestSnap);
    animate(y, getSnapPixels(bestSnap), {
      type: 'spring',
      bounce: 0,
      duration: 0.36,
      velocity: velocityPxPerSec,
    });
  };

  return (
    <>
      {/* Mobile Draggable iOS Sheet (< 768px) */}
      <motion.section
        aria-label="Festival explorer sheet"
        style={{ y }}
        className="night-glass fixed inset-x-0 top-0 z-30 flex h-dvh flex-col rounded-t-[26px] border-t shadow-[0_-12px_42px_rgba(0,0,0,0.55)] md:hidden"
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className="flex shrink-0 cursor-grab flex-col items-center px-4 pt-2.5 pb-2 select-none active:cursor-grabbing"
        >
          <span className="h-1.5 w-10 rounded-full bg-white/25" />
          {header ? <div className="mt-2.5 w-full">{header}</div> : null}
        </div>

        <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-32">{children}</div>
      </motion.section>

      {/* Desktop Floating Apple Maps Panel (>= 768px) */}
      <aside
        aria-label="Festival explorer panel"
        className={cn(
          'night-glass fixed top-[74px] bottom-4 left-4 z-30 hidden w-[410px] flex-col overflow-hidden rounded-[24px] border shadow-[0_20px_50px_rgba(0,0,0,0.55)] md:flex',
        )}
      >
        {header ? <div className="shrink-0 px-4 pt-4 pb-2">{header}</div> : null}
        <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-6">{children}</div>
      </aside>
    </>
  );
}
