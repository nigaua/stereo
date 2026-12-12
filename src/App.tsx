import { useEffect, useState } from 'react';
import { FestivalExperiencePage } from '@/pages/FestivalExperiencePage';
import {
  OrganizerDashboardPage,
  type OrganizerTab,
} from '@/pages/OrganizerDashboardPage';
import { StaffCheckInPage } from '@/pages/StaffCheckInPage';
import { FestivalProvider } from '@/store/festivalStore';

type SurfaceRoute = '/' | '/staff' | OrganizerTab;

function resolveSurfaceRoute(): SurfaceRoute {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/staff') return '/staff';
  if (path === '/organizer/totems') return '/organizer/totems';
  if (path === '/organizer/simulator') return '/organizer/simulator';
  if (path === '/organizer/engine') return '/organizer/engine';
  if (path.startsWith('/organizer') || path === '/admin') return '/organizer';
  return '/';
}

function RouterView() {
  const [route, setRoute] = useState<SurfaceRoute>(resolveSurfaceRoute);

  useEffect(() => {
    const onPopState = () => setRoute(resolveSurfaceRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateOrganizer = (nextTab: OrganizerTab) => {
    if (window.location.pathname !== nextTab) {
      window.history.pushState({}, '', nextTab);
    }
    setRoute(nextTab);
    window.scrollTo({ top: 0 });
  };

  if (route === '/staff') {
    return <StaffCheckInPage />;
  }

  if (route.startsWith('/organizer')) {
    return (
      <OrganizerDashboardPage
        subRoute={route as OrganizerTab}
        onNavigate={navigateOrganizer}
      />
    );
  }

  // Default: 100% pure consumer QR festival experience (zero admin/demo chrome)
  return <FestivalExperiencePage />;
}

export function App() {
  return (
    <FestivalProvider>
      <RouterView />
    </FestivalProvider>
  );
}

export default App;
