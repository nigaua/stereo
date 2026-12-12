import { motion } from 'motion/react';
import {
  Clock,
  Compass,
  LayoutDashboard,
  QrCode,
  Radio,
  ScanLine,
  Sliders,
} from 'lucide-react';
import { formatHHMM } from '@/data/festivalMapGeo';
import { useFestival } from '@/store/festivalStore';
import { cn } from '@/lib/cn';

export type AppRoute =
  | '/'
  | '/fan'
  | '/fan/pass'
  | '/organizer'
  | '/organizer/simulator'
  | '/organizer/engine'
  | '/staff';

export interface TopChromeProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenSimulatorDrawer?: () => void;
}

const FLUID_SPRING = { type: 'spring' as const, bounce: 0, duration: 0.35 };

export function SetRouteMark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="#14161A" />
        <path
          d="M9 21C9 16.5 13 16.5 16 14.5C19 12.5 23 12.5 23 9"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="9" cy="21" r="2.75" fill="#FFFFFF" />
        <circle cx="23" cy="9" r="3" fill="#2F5BD3" />
      </svg>
      <span className="flex items-baseline gap-1.5">
        <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">SetRoute</span>
        <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">STEREO</span>
      </span>
    </span>
  );
}

export function TopChrome({
  currentRoute,
  onNavigate,
  onOpenSimulatorDrawer,
}: TopChromeProps) {
  const { state, syncMode, peerCount, activeGroup } = useFestival();

  const activeBookingsForGroup = state.bookings.filter(
    (b) => b.groupId === activeGroup.id && b.status === 'active',
  );
  const pendingOffersForGroup = state.offers.filter(
    (o) =>
      o.status === 'pending' &&
      (o.standbyGroupId === activeGroup.id || o.moverGroupId === activeGroup.id),
  );

  const navItems: Array<{
    route: AppRoute;
    label: string;
    shortLabel: string;
    icon: typeof Compass;
    badge?: number;
  }> = [
    { route: '/fan', label: 'Fan Planner', shortLabel: 'Planner', icon: Compass },
    {
      route: '/fan/pass',
      label: 'Pass & Offers',
      shortLabel: 'Pass',
      icon: QrCode,
      badge: pendingOffersForGroup.length || activeBookingsForGroup.length || undefined,
    },
    {
      route: '/organizer',
      label: 'Organizer',
      shortLabel: 'Admin',
      icon: LayoutDashboard,
    },
    { route: '/staff', label: 'Staff Gate', shortLabel: 'Gate', icon: ScanLine },
  ];

  const isActiveTab = (itemRoute: AppRoute) => {
    if (itemRoute === '/organizer') {
      return currentRoute.startsWith('/organizer');
    }
    return currentRoute === itemRoute;
  };

  return (
    <header className="translucent-chrome sticky top-0 z-40 border-b border-border/80">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 cursor-pointer active:scale-[0.98] transition-transform"
        >
          <SetRouteMark />
        </button>

        {/* Fluid Segmented Role Switcher */}
        <nav
          aria-label="Application views"
          className="flex items-center rounded-lg border border-border bg-surface-subtle/80 p-1"
        >
          {navItems.map((item) => {
            const active = isActiveTab(item.route);
            const Icon = item.icon;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => onNavigate(item.route)}
                className={cn(
                  'relative flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 sm:px-3 text-xs sm:text-[13px] font-medium cursor-pointer select-none transition-colors duration-150',
                  active ? 'text-ink' : 'text-ink-secondary hover:text-ink',
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="top-chrome-active-pill"
                    transition={FLUID_SPRING}
                    className="absolute inset-0 rounded-md border border-border/80 bg-surface shadow-sm"
                  />
                ) : null}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                  <span className="hidden md:inline">{item.label}</span>
                  <span className="md:hidden">{item.shortLabel}</span>
                  {item.badge ? (
                    <span
                      className={cn(
                        'inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold tabular-nums',
                        pendingOffersForGroup.length > 0 && item.route === '/fan/pass'
                          ? 'bg-accent text-white'
                          : 'bg-surface-subtle text-ink-secondary',
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right Live Clock + Sync Indicator + Quick World Simulator Trigger */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div
            title={
              syncMode === 'cloud-realtime'
                ? `Supabase Realtime Connected (${peerCount} active screen${peerCount === 1 ? '' : 's'})`
                : 'Local Multi-Tab Sync Active'
            }
            className="hidden items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs lg:inline-flex"
          >
            <Radio
              className={cn(
                'h-3 w-3',
                syncMode === 'cloud-realtime' ? 'text-success' : 'text-accent',
              )}
              strokeWidth={2}
            />
            <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
              {syncMode === 'cloud-realtime' ? `Live · ${peerCount}` : 'Local Sync'}
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenSimulatorDrawer
                ? onOpenSimulatorDrawer()
                : onNavigate('/organizer/simulator')
            }
            title="Open Festival Clock & World Telemetry Controls"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5 text-xs font-medium text-ink shadow-sm transition-[background-color,transform] duration-150 hover:bg-surface-subtle active:scale-[0.97] cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5 text-accent" strokeWidth={1.85} />
            <span className="font-mono font-semibold tabular-nums">
              {formatHHMM(state.clockMinutes)}
            </span>
            <Sliders className="hidden h-3.5 w-3.5 text-ink-muted sm:inline" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  );
}
