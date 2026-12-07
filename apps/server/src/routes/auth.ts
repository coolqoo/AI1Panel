import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  changePasswordSchema,
  disableTotpSchema,
  loginSchema,
  setupSchema,
  totpCodeSchema,
  type AuthStatus,
  type LoginResult,
} from '@ai1panel/shared';
import type { AppEnv } from '../app-context';
import type { AdminRow } from '../db/schema';
import { AppError } from '../lib/errors';
import { clientIp, isSecureRequest, parseJson, SESSION_COOKIE } from '../lib/http';
import { RateLimiter } from '../lib/rate-limit';

const loginLimiter = new RateLimiter(10, 10 * 60_000);

function publicUser(u: AdminRow) {
  return { username: u.username, totpEnabled: u.totpEnabled };
}

async function issueSession(c: Context<AppEnv>, user: AdminRow) {
  const { auth, config } = c.var.deps;
  const { token } = await auth.createSession(user.id, clientIp(c), c.req.header('user-agent') ?? null);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: Math.floor(config.sessionTtlMs / 1000),
  });
}

export const authRoutes = new Hono<AppEnv>()
  .get('/status', async (c) => {
    const { auth } = c.var.deps;
    const initialized = await auth.isInitialized();
    const session = initialized ? await auth.resolveSession(getCookie(c, SESSION_COOKIE)) : null;
    const body: AuthStatus = {
      initialized,
      authenticated: !!session,
      user: session ? publicUser(session.user) : null,
    };
    return c.json(body);
  })
  .post('/setup', async (c) => {
    const input = await parseJson(c, setupSchema);
    const user = await c.var.deps.auth.setup(input.username, input.password);
    await issueSession(c, user);
    await c.var.deps.audit.record({ action: 'auth.setup', target: user.username, ip: clientIp(c) });
    return c.json({ user: publicUser(user) });
  })
  .post('/login', async (c) => {
    const ip = clientIp(c) ?? 'unknown';
    if (!loginLimiter.hit(ip)) throw new AppError('RATE_LIMITED', 'auth.rateLimited');
    const { auth, audit } = c.var.deps;
    if (!(await auth.isInitialized())) throw new AppError('NOT_INITIALIZED');
    const input = await parseJson(c, loginSchema);
    try {
      const { user, needOtp } = await auth.verifyLogin(input.username, input.password, input.otp || undefined);
      if (needOtp) return c.json<LoginResult>({ needOtp: true });
      loginLimiter.reset(ip);
      await issueSession(c, user);
      await audit.record({ action: 'auth.login', target: user.username, ip });
      return c.json<LoginResult>({ needOtp: false, user: publicUser(user) });
    } catch (err) {
      await audit.record({ action: 'auth.login', target: input.username, status: 'failed', detail: err instanceof AppError ? err.code : 'error', ip });
      throw err;
    }
  })
  .post('/logout', async (c) => {
    await c.var.deps.auth.destroySession(getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  })
  .post('/password', async (c) => {
    const input = await parseJson(c, changePasswordSchema);
    const { user, sessionId } = c.var.session;
    await c.var.deps.auth.changePassword(user, input.currentPassword, input.newPassword);
    await c.var.deps.auth.destroyOtherSessions(user.id, sessionId);
    await c.var.deps.audit.record({ action: 'auth.password', target: user.username, ip: clientIp(c) });
    return c.json({ ok: true });
  })
  .post('/2fa/setup', async (c) => {
    const result = await c.var.deps.auth.beginTotp(c.var.session.user);
    return c.json(result);
  })
  .post('/2fa/enable', async (c) => {
    const { code } = await parseJson(c, totpCodeSchema);
    const recoveryCodes = await c.var.deps.auth.enableTotp(c.var.session.user, code);
    await c.var.deps.audit.record({ action: 'auth.2fa.enable', target: c.var.session.user.username, ip: clientIp(c) });
    return c.json({ recoveryCodes });
  })
  .post('/2fa/disable', async (c) => {
    const input = await parseJson(c, disableTotpSchema);
    await c.var.deps.auth.disableTotp(c.var.session.user, input.password, input.code);
    await c.var.deps.audit.record({ action: 'auth.2fa.disable', target: c.var.session.user.username, ip: clientIp(c) });
    return c.json({ ok: true });
  });

export const auditRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('pageSize') ?? 20) || 20));
  return c.json(await c.var.deps.audit.list(page, pageSize));
});
