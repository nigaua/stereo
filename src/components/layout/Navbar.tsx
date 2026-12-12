import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface NavbarProps {
  currentPath: '/' | '/app';
  onNavigate: (path: '/' | '/app') => void;
}

export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width="24"
        height="24"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="#14161A" />
        <rect x="7" y="9" width="7" height="14" rx="2" fill="#FFFFFF" />
        <rect x="18" y="9" width="7" height="14" rx="2" fill="#2F5BD3" />
      </svg>
      <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Stereo</span>
    </span>
  );
}

export function Navbar({ currentPath, onNavigate }: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('/');
          }}
          className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 rounded-md"
        >
          <BrandMark />
        </a>

        <nav aria-label="Primary navigation" className="flex items-center gap-1 sm:gap-2">
          <a
            href="#tokens"
            className="hidden rounded-md px-3 py-2 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-subtle hover:text-ink sm:inline-flex"
          >
            Design System
          </a>
          <a
            href="#ownership"
            className="hidden rounded-md px-3 py-2 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-subtle hover:text-ink sm:inline-flex"
          >
            Architecture
          </a>
          {currentPath === '/' ? (
            <Button size="sm" onClick={() => onNavigate('/app')}>
              Open Workspace
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/')}>
              Back to Landing
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
