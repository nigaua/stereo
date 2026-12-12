import { useEffect, useState } from 'react';
import { LineupOnboardingPage } from '@/pages/LineupOnboardingPage';
import { EntryQrPage } from '@/pages/EntryQrPage';

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/app',
  );

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePathname(window.location.pathname));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (pathname === '/qr') {
    return <EntryQrPage />;
  }

  // Root `/` and `/app` render the mobile-first client lineup onboarding flow
  return <LineupOnboardingPage />;
}

export default App;
