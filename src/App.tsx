import { useEffect, useState } from 'react';
import { TopChrome, type AppRoute } from '@/components/layout/TopChrome';
import { WorldSimulatorDrawer } from '@/components/organizer/WorldSimulatorPanel';
import { FanPassPage } from '@/pages/FanPassPage';
import { FanPlannerPage } from '@/pages/FanPlannerPage';
import { LandingPage } from '@/pages/LandingPage';
import { OrganizerDashboardPage } from '@/pages/OrganizerDashboardPage';
import { StaffCheckInPage } from '@/pages/StaffCheckInPage';
import { FestivalProvider } from '@/store/festivalStore';

const VALID_ROUTES: AppRoute[] = [
  '/',
  '/fan',
  '/fan/pass',
  '/organizer',
  '/organizer/simulator',
  '/organizer/engine',
  '/staff',
];

function readCurrentRoute(): AppRoute {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if ((VALID_ROUTES as string[]).includes(path)) {
    return path as AppRoute;
  }
  if (path === '/app') return '/organizer';
  return '/';
}

function SetRouteShell() {
  const [route, setRoute] = useState<AppRoute>(readCurrentRoute);
  const [simDrawerOpen, setSimDrawerOpen] = useState(false);

  useEffect(() => {
    const onPopState = () => setRoute(readCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextRoute: AppRoute) => {
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopChrome
        currentRoute={route}
        onNavigate={navigate}
        onOpenSimulatorDrawer={() => setSimDrawerOpen(true)}
      />

      {route === '/' ? <LandingPage onNavigate={navigate} /> : null}
      {route === '/fan' ? <FanPlannerPage onNavigate={navigate} /> : null}
      {route === '/fan/pass' ? <FanPassPage onNavigate={navigate} /> : null}
      {route === '/organizer' ||
      route === '/organizer/simulator' ||
      route === '/organizer/engine' ? (
        <OrganizerDashboardPage subRoute={route} onNavigate={navigate} />
      ) : null}
      {route === '/staff' ? <StaffCheckInPage /> : null}

      <WorldSimulatorDrawer
        open={simDrawerOpen}
        onClose={() => setSimDrawerOpen(false)}
      />
    </div>
  );
}

export function App() {
  return (
    <FestivalProvider>
      <SetRouteShell />
    </FestivalProvider>
  );
}

export default App;
