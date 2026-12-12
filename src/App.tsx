import { useEffect, useState } from 'react';
import { navigateTo } from '@/api/client';
import { FanAppPage } from '@/pages/FanAppPage';
import { FanPassPage } from '@/pages/FanPassPage';
import { StaffConsolePage } from '@/pages/StaffConsolePage';
import { StageOpsPage } from '@/pages/StageOpsPage';
import { PresenterQrPage } from '@/pages/PresenterQrPage';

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

  const passMatch = /^\/app\/pass\/([^/]+)$/.exec(pathname);
  const isKnownNonRedirectRoute =
    pathname === '/app' ||
    Boolean(passMatch) ||
    pathname === '/staff' ||
    pathname === '/ops' ||
    pathname === '/qr';

  useEffect(() => {
    if (!isKnownNonRedirectRoute) {
      navigateTo('/app', { replace: true });
    }
  }, [isKnownNonRedirectRoute, pathname]);

  if (passMatch) {
    return <FanPassPage code={decodeURIComponent(passMatch[1])} />;
  }

  if (pathname === '/staff') {
    return <StaffConsolePage />;
  }

  if (pathname === '/ops') {
    return <StageOpsPage />;
  }

  if (pathname === '/qr') {
    return <PresenterQrPage />;
  }

  return <FanAppPage />;
}

export default App;
