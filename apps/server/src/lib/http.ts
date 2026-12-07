import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { z } from 'zod';
import type { AppEnv } from '../app-context';
import { AppError } from './errors';

export const SESSION_COOKIE = 'ai1p_session';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'ai1panel';

export function clientIp(c: Context<AppEnv>): string | null {
  if (process.env.TRUST_PROXY === 'true') {
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',')[0]!.trim();
    const real = c.req.header('x-real-ip');
    if (real) return real.trim();
  }
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

export function isSecureRequest(c: Context<AppEnv>): boolean {
  const pref = c.var.deps.config.cookieSecure;
  if (pref !== 'auto') return pref;
  if (new URL(c.req.url).protocol === 'https:') return true;
  return c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'https';
}

export async function parseJson<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    raw = {};
  }
  return parseWith(schema, raw);
}

export function parseWith<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError('VALIDATION', issue ? issue.message : 'invalid request');
  }
  return result.data;
}

export function intParam(value: string | undefined, name = 'id'): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new AppError('VALIDATION', `invalid ${name}`);
  return n;
}
