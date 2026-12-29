import { useCallback, useEffect, useState } from 'react';
import { parseRouteHash, routeHref, type RouteId } from '../dashboard/routes';

/** Minimal hash router so the dashboard works from both the extension and Vite dev. */
export function useHashRoute(): [RouteId, (route: RouteId) => void] {
  const [route, setRoute] = useState<RouteId>(() =>
    typeof window === 'undefined' ? 'overview' : parseRouteHash(window.location.hash),
  );

  useEffect(() => {
    const onHashChange = (): void => setRoute(parseRouteHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: RouteId) => {
    const href = routeHref(next);
    if (window.location.hash !== href) window.location.hash = href;
    setRoute(next);
    window.scrollTo?.({ top: 0 });
  }, []);

  return [route, navigate];
}
