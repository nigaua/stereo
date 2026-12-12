import { useState, type ReactNode } from 'react';
import { ArrowLeft, Menu, X } from 'lucide-react';
import { BrandMark } from '@/components/layout/Navbar';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';

export interface AppNavItem {
  id: string;
  label: string;
  icon: ReactNode;
}

export interface AppShellProps {
  items: AppNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onNavigateHome: () => void;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  items,
  activeId,
  onSelect,
  onNavigateHome,
  title,
  subtitle,
  actions,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navList = (
    <div className="flex h-full flex-col justify-between p-3">
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between px-2 pt-1">
          <button
            type="button"
            onClick={onNavigateHome}
            className="cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
          >
            <BrandMark />
          </button>
          <Badge tone="neutral" className="font-mono text-[11px]">
            v0.1
          </Badge>
        </div>

        <nav aria-label="Workspace navigation" className="flex flex-col gap-1">
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.id);
                  setMobileOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex min-h-[40px] w-full items-center gap-2.5 rounded-md px-3 text-left text-sm font-medium cursor-pointer',
                  'transition-colors duration-150 ease-out',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35',
                  isActive
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                )}
              >
                <span className="shrink-0">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border pt-3">
        <button
          type="button"
          onClick={onNavigateHome}
          className="flex min-h-[40px] w-full items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-subtle hover:text-ink cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          <span>Landing Overview</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface md:block">
        <div className="sticky top-0 h-dvh">{navList}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-ink/30"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 max-w-[82vw] flex-col border-r border-border bg-surface shadow-md">
            <div className="flex items-center justify-end border-b border-border px-3 py-2">
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{navList}</div>
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-border bg-surface/90 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-11 w-11 -ml-2 items-center justify-center rounded-md text-ink-secondary hover:bg-surface-subtle hover:text-ink md:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink">
                {title}
              </h1>
              {subtitle ? (
                <p className="hidden truncate text-xs text-ink-muted sm:block">{subtitle}</p>
              ) : null}
            </div>
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
