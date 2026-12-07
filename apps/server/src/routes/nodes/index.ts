import { Hono } from 'hono';
import type { ModuleId } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { nodeContext } from './_shared';
import { appRoutes } from './apps';
import { containerRoutes } from './containers';
import { cronjobRoutes } from './cronjobs';
import { fileRoutes } from './files';
import { logRoutes } from './logs';
import { overviewRoutes } from './overview';
import { terminalRoutes } from './terminal';
import { websiteRoutes } from './websites';

/** Module id (shared registry) -> router. Add V2 modules here. */
const MODULE_ROUTERS: Partial<Record<ModuleId, Hono<AppEnv>>> = {
  overview: overviewRoutes,
  containers: containerRoutes,
  websites: websiteRoutes,
  files: fileRoutes,
  apps: appRoutes,
  logs: logRoutes,
  terminal: terminalRoutes,
  cronjobs: cronjobRoutes,
};

export function buildNodeRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  router.use('*', nodeContext);
  for (const [id, sub] of Object.entries(MODULE_ROUTERS)) router.route(`/${id}`, sub!);
  return router;
}
