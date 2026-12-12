import { useEffect, useState } from 'react';
import { AppPage } from '@/pages/AppPage';
import { LandingPage } from '@/pages/LandingPage';

type RoutePath = '/' | '/app';

function readRoute(): RoutePath {
  return window.location.pathname.startsWith('/app') ? '/app' : '/';
}

export function App() {
  const [route, setRoute] = useState<RoutePath>(readRoute);

  useEffect(() => {
    const handlePopState = () => setRoute(readRoute());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (nextRoute: RoutePath) => {
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
  };

  if (route === '/app') {
    return <AppPage onNavigateHome={() => navigate('/')} />;
  }

  return <LandingPage onOpenApp={() => navigate('/app')} />;
}

export default App;
