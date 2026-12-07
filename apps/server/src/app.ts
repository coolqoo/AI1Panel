import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { ApiErrorBody } from '@ai1panel/shared';
import type { AppEnv, Deps } from './app-context';
import type { AppConfig } from './config/env';
import { openDatabase, type DbHandle } from './db';
import { AppError, isAppError } from './lib/errors';
import { csrfGuard, requireAuth } from './middleware/auth';
import { spaStatic } from './middleware/static';
import { auditRoutes, authRoutes } from './routes/auth';
import { fleetRoutes, groupRoutes, serverRoutes } from './routes/fleet';
import { buildNodeRoutes } from './routes/nodes';
import { SecretBox } from './security/crypto';
import { AuditService } from './services/audit';
import { AuthService } from './services/auth';
import { FleetPoller } from './services/fleet-poller';
import { ServerRegistry } from './services/servers';

export function createDeps(config: AppConfig): { deps: Deps; handle: DbHandle } {
  const handle = openDatabase(config.dbFile);
  const box = new SecretBox(config.masterKey);
  const registry = new ServerRegistry(handle.db, box);
  const deps: Deps = {
    config,
    db: handle.db,
    box,
    auth: new AuthService(handle.db, box, config.sessionTtlMs),
    registry,
    audit: new AuditService(handle.db),
    poller: new FleetPoller(registry, config.pollIntervalMs),
  };
  return { deps, handle };
}

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
  });
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.onError((err, c) => {
    if (isAppError(err)) {
      return c.json<ApiErrorBody>({ error: { code: err.code, message: err.message } }, err.status);
    }
    console.error('[ai1panel] unhandled', err);
    return c.json<ApiErrorBody>({ error: { code: 'INTERNAL', message: 'internal error' } }, 500);
  });

  app.get('/api/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/*', csrfGuard);
  app.use('/api/*', requireAuth);

  app.route('/api/auth', authRoutes);
  app.route('/api/audit-logs', auditRoutes);
  app.route('/api/fleet', fleetRoutes);
  app.route('/api/servers', serverRoutes);
  app.route('/api/groups', groupRoutes);
  app.route('/api/nodes/:nodeId', buildNodeRoutes());

  app.all('/api/*', () => {
    throw new AppError('NOT_FOUND', 'no such endpoint');
  });

  if (deps.config.webDistDir) app.use('*', spaStatic(deps.config.webDistDir));

  return app;
}
