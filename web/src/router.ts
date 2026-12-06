import { useEffect, useState } from 'react';

// A tiny hash router: four screens don't justify a routing library.

export type Route = 'candidate' | 'results' | 'verify' | 'admin';

export const ROUTES: { id: Route; label: string }[] = [
  { id: 'candidate', label: 'Candidate portal' },
  { id: 'results', label: 'Results' },
  { id: 'verify', label: 'Verify admit card' },
  { id: 'admin', label: 'Admin' },
];

function current(): Route {
  // A scanned admit card QR code opens /?verify=<token>
  if (new URLSearchParams(location.search).has('verify')) return 'verify';
  const id = location.hash.replace(/^#\//, '') as Route;
  return ROUTES.some((r) => r.id === id) ? id : 'candidate';
}

export function navigate(route: Route): void {
  if (location.search) history.replaceState(null, '', `/#/${route}`);
  location.hash = `/${route}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(current);
  useEffect(() => {
    const onChange = () => setRoute(current());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
