import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { UNAUTHORIZED_EVENT } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { useAuthStatus } from '@/lib/queries';
import { ErrorState, Spinner } from '../ops/primitives';

function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Spinner className="size-5" />
    </div>
  );
}

/** Routes the user to /setup or /login until there is a valid session. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { data, isLoading, error, refetch } = useAuthStatus();
  const location = useLocation();
  const qc = useQueryClient();

  useEffect(() => {
    const onUnauthorized = () => void qc.invalidateQueries({ queryKey: qk.authStatus });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [qc]);

  if (error && !data) return <div className="grid min-h-dvh place-items-center"><ErrorState error={error} onRetry={() => void refetch()} /></div>;
  if (isLoading || !data) return <FullPageSpinner />;
  if (!data.initialized) return <Navigate to="/setup" replace />;
  if (!data.authenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Only for /setup and /login: bounce away when not applicable. */
export function PublicOnly({ mode, children }: { mode: 'setup' | 'login'; children: ReactNode }) {
  const { data, isLoading, error, refetch } = useAuthStatus();
  if (error && !data) return <div className="grid min-h-dvh place-items-center"><ErrorState error={error} onRetry={() => void refetch()} /></div>;
  if (isLoading || !data) return <FullPageSpinner />;
  if (data.authenticated) return <Navigate to="/" replace />;
  if (mode === 'setup' && data.initialized) return <Navigate to="/login" replace />;
  if (mode === 'login' && !data.initialized) return <Navigate to="/setup" replace />;
  return <>{children}</>;
}
