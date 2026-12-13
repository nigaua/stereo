import { Organizer } from '@/pages/Organizer';
import { useEffect, useState } from 'react';
import { LineupOnboardingPage } from '@/pages/LineupOnboardingPage';
import { EntryQrPage } from '@/pages/EntryQrPage';
import { StaffDashboardPage } from '@/pages/StaffDashboardPage';

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/qr',
  );

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePathname(window.location.pathname));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (pathname === '/organizer') return <Organizer />;
  if (pathname === '/' || pathname === '/qr') {
    return <EntryQrPage />;
  }

  if (pathname === '/staff') {
    return <StaffDashboardPage />;
  }

  // `/app` renders the mobile-first client flow
  return <LineupOnboardingPage />;
}

export default App;
