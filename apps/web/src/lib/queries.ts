import { useQuery } from '@tanstack/react-query';
import type { AuthStatus, FleetOverview } from '@ai1panel/shared';
import { api } from './api';
import { qk } from './hooks';

export function useAuthStatus() {
  return useQuery({ queryKey: qk.authStatus, queryFn: () => api<AuthStatus>('/api/auth/status'), staleTime: 30_000 });
}

/** Fleet overview from the server-side heartbeat cache (cheap to poll). */
export function useFleet(refetchMs = 10_000) {
  return useQuery({
    queryKey: qk.fleet,
    queryFn: () => api<FleetOverview>('/api/fleet/overview'),
    refetchInterval: refetchMs,
    refetchIntervalInBackground: false,
  });
}
