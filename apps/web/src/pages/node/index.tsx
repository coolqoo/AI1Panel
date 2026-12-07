import { lazy, Suspense, type ComponentType } from 'react';
import { Navigate, useParams } from 'react-router';
import { isModuleId, MODULE_REGISTRY, type ModuleId } from '@ai1panel/shared';
import { Spinner } from '@/components/ops/primitives';

/**
 * Module id -> page component. Pages are code-split so xterm / CodeMirror only
 * load when a module that needs them is opened.
 */
const PAGES: Partial<Record<ModuleId, ComponentType>> = {
  overview: lazy(() => import('./overview/overview-page')),
  containers: lazy(() => import('./containers/containers-page')),
  websites: lazy(() => import('./websites/websites-page')),
  files: lazy(() => import('./files/files-page')),
  apps: lazy(() => import('./apps/apps-page')),
  logs: lazy(() => import('./logs/logs-page')),
  terminal: lazy(() => import('./terminal/terminal-page')),
  cronjobs: lazy(() => import('./cronjobs/cronjobs-page')),
};

export function NodeModuleRoute() {
  const { module = 'overview', nodeId } = useParams();
  const meta = isModuleId(module) ? MODULE_REGISTRY.find((m) => m.id === module) : undefined;
  const Page = meta?.enabled ? PAGES[meta.id] : undefined;
  if (!Page) return <Navigate to={`/nodes/${nodeId}/overview`} replace />;
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <Spinner className="size-5" />
        </div>
      }
    >
      {/* key: remount the page when switching nodes so local state resets */}
      <Page key={`${nodeId}-${module}`} />
    </Suspense>
  );
}
