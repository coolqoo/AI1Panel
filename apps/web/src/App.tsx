import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { ApiError } from '@/lib/api';
import { ThemeProvider, useTheme } from '@/lib/theme';
import { ConfirmProvider } from '@/components/ui/confirm';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PublicOnly, RequireAuth } from '@/components/layout/auth-gate';
import { NodeWorkspaceShell } from '@/components/layout/node-shell';
import { NodeModuleRoute } from '@/pages/node';
import { LoginPage, SetupPage } from '@/pages/auth/auth-pages';
import { FleetPage, FleetScope } from '@/pages/fleet/fleet-page';
import { SecurityPage } from '@/pages/security/security-page';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 5_000,
      retry: (count, err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 400 || err.status === 404 || err.code === 'PANEL_AUTH')) return false;
        return count < 1;
      },
    },
  },
});

function ThemedToaster() {
  const { resolved } = useTheme();
  return (
    <Toaster
      theme={resolved}
      position="bottom-center"
      toastOptions={{
        classNames: {
          toast: '!rounded-lg !border !border-line !bg-surface !text-fg !shadow-lg !font-sans !text-body',
          description: '!text-muted',
        },
      }}
    />
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <BrowserRouter>
            <ConfirmProvider>
              <Routes>
                <Route path="/setup" element={<PublicOnly mode="setup"><SetupPage /></PublicOnly>} />
                <Route path="/login" element={<PublicOnly mode="login"><LoginPage /></PublicOnly>} />
                <Route path="/security" element={<RequireAuth><SecurityPage /></RequireAuth>} />
                <Route element={<RequireAuth><FleetScope /></RequireAuth>}>
                  <Route path="/" element={<FleetPage />} />
                  <Route path="/nodes/:nodeId" element={<NodeWorkspaceShell />}>
                    <Route index element={<Navigate to="overview" replace />} />
                    <Route path=":module" element={<NodeModuleRoute />} />
                  </Route>
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ConfirmProvider>
            <ThemedToaster />
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
