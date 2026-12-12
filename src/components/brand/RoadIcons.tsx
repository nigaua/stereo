import type { SVGProps } from 'react';
import type { VenueCategory } from '@/data/mockVenues';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconBurger(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M4 10.5C4 6.9 7.6 4.5 12 4.5s8 2.4 8 6H4Z" />
      <path d="M3.5 14h17" />
      <path d="M5 17.5h14a1 1 0 0 1-1 2H6a1 1 0 0 1-1-2Z" />
      <path d="M8.5 7.5h.01M12 6.8h.01M15.5 7.5h.01" />
    </Base>
  );
}

export function IconWheel(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="10" r="6.5" />
      <circle cx="12" cy="10" r="1.4" />
      <path d="M12 3.5v13M5.5 10h13M7.4 5.4l9.2 9.2M16.6 5.4l-9.2 9.2" />
      <path d="M9 21l3-4.5L15 21" />
    </Base>
  );
}

export function IconWC(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="7" cy="5" r="1.6" />
      <circle cx="17" cy="5" r="1.6" />
      <path d="M5.2 9h3.6l.7 6H8.3l-.3 5.5H6l-.3-5.5H4.5l.7-6Z" />
      <path d="M15.2 9h3.6l1.7 7h-2v4.5h-3V16h-2l1.7-7Z" />
      <path d="M12 3v18" strokeDasharray="2 2.4" />
    </Base>
  );
}

export function IconCocktail(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M4 4.5h16L12 13 4 4.5Z" />
      <path d="M12 13v7M8 20.5h8" />
      <path d="M15.5 4.5 18 1.8" />
      <circle cx="9.5" cy="7.5" r="0.4" />
    </Base>
  );
}

export function IconBag(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M5 8h14l-1 12.5H6L5 8Z" />
      <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
    </Base>
  );
}

export function IconAll(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M4 12h12" />
      <path d="M12 6l6 6-6 6" />
      <path d="M4 6v12" strokeDasharray="2 2.6" />
    </Base>
  );
}

export function IconWalk(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="13" cy="4" r="1.7" />
      <path d="M11 21l2-6-2.5-2.5L12 8l3.5 3.5 2.5 1" />
      <path d="M12 8l-3.5 2L7 13.5M13 15l3 6" />
    </Base>
  );
}

export function IconQueue(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="5" cy="7" r="1.6" />
      <circle cx="12" cy="7" r="1.6" />
      <circle cx="19" cy="7" r="1.6" />
      <path d="M3 18v-5.5a2 2 0 0 1 4 0V18M10 18v-5.5a2 2 0 0 1 4 0V18M17 18v-5.5a2 2 0 0 1 4 0V18" />
    </Base>
  );
}

export function IconClock(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Base>
  );
}

export function IconStop(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M8.2 2.8h7.6l5.4 5.4v7.6l-5.4 5.4H8.2l-5.4-5.4V8.2l5.4-5.4Z" />
      <path d="M8 12h8" />
    </Base>
  );
}

export function IconPin(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </Base>
  );
}

export function IconStage(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M3 9c3-3 15-3 18 0" />
      <path d="M4.5 9v10M19.5 9v10M3 19h18" />
      <path d="M9 13.5a3 3 0 0 0 6 0" />
      <path d="M12 13.5V11" />
    </Base>
  );
}

export function IconWave(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M2.5 9c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 3-2" />
      <path d="M2.5 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 3-2" />
    </Base>
  );
}

export function IconUsers(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4a5.5 5.5 0 0 1 2.5 5.1" />
    </Base>
  );
}

export function IconShield(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6L12 3Z" />
      <path d="M8.8 12l2.3 2.3 4.2-4.6" />
    </Base>
  );
}

export function IconUTurn(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M9 14L4.5 9.5 9 5" />
      <path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3" />
    </Base>
  );
}

export function IconArrowRoute(p: IconProps) {
  return (
    <Base {...p} strokeWidth={2.6}>
      <path d="M4 12h14" />
      <path d="M13 6l6 6-6 6" />
    </Base>
  );
}

export function IconTicket(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z" />
      <path d="M10 6v12" strokeDasharray="2.5 2.5" />
    </Base>
  );
}

export function IconSwap(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M4 8h15" />
      <path d="M15 4l4 4-4 4" />
      <path d="M20 16H5" />
      <path d="M9 12l-4 4 4 4" />
    </Base>
  );
}

export function IconLock(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
      <circle cx="12" cy="16" r="1" />
    </Base>
  );
}

export function IconCalendar(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
      <path d="M8.5 14.5h3M14.5 14.5h1" />
    </Base>
  );
}

export function IconRefresh(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" />
      <path d="M20 20v-4h-4" />
    </Base>
  );
}

export function IconBell(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M6 10a6 6 0 0 1 12 0c0 4 1.8 5.5 2.5 6.5H3.5C4.2 15.5 6 14 6 10Z" />
      <path d="M9.5 19.5a2.5 2.5 0 0 0 5 0" />
    </Base>
  );
}

export function IconCheck(p: IconProps) {
  return (
    <Base {...p} strokeWidth={2.6}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Base>
  );
}

export const CATEGORY_ICON: Record<VenueCategory, (p: IconProps) => React.JSX.Element> = {
  food: IconBurger,
  entertainment: IconWheel,
  toilet: IconWC,
  drinks: IconCocktail,
  merch: IconBag,
};

/** Small pulsing LIVE beacon (green = live, grey = no data). */
export function LiveBeacon({ live, className = '' }: { live: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
        live ? 'bg-arrow anim-beacon' : 'bg-ink-3'
      } ${className}`}
    />
  );
}
