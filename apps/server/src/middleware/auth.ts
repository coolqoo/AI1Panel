import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../app-context';
import { AppError } from '../lib/errors';
import { CSRF_HEADER, CSRF_VALUE, SESSION_COOKIE } from '../lib/http';

const PUBLIC_PATHS = new Set(['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login', '/api/auth/logout']);

/**
 * Mutating requests must carry a custom header. Browsers cannot add it
 * cross-origin without a CORS preflight (which we never allow), so together
 * with SameSite=Lax cookies this blocks CSRF.
 */
export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (c.req.header(CSRF_HEADER) !== CSRF_VALUE) throw new AppError('FORBIDDEN', 'missing CSRF header');
  }
  await next();
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path)) return next();
  const session = await c.var.deps.auth.resolveSession(getCookie(c, SESSION_COOKIE));
  if (!session) throw new AppError('UNAUTHORIZED');
  c.set('session', session);
  await next();
};
