import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../app-context';
import { clientIp, intParam } from '../../lib/http';

/** Loads the node from `:nodeId`, decrypts its key and attaches a client. */
export const nodeContext: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { registry } = c.var.deps;
  const row = await registry.getRow(intParam(c.req.param('nodeId'), 'nodeId'));
  c.set('node', row);
  c.set('panel', registry.clientFor(row));
  await next();
};

/** Runs a write operation against a node and records it in the audit log. */
export async function audited<T>(c: Context<AppEnv>, action: string, target: string, fn: () => Promise<T>): Promise<T> {
  const { audit } = c.var.deps;
  const node = c.var.node;
  const base = { action, serverId: node.id, serverName: node.name, target, ip: clientIp(c) };
  try {
    const result = await fn();
    await audit.record(base);
    return result;
  } catch (err) {
    await audit.record({ ...base, status: 'failed', detail: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export const pageSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(500).default(20),
});

export const pagedSearch = pageSchema.extend({ info: z.string().trim().max(200).default('') });

export function asList<T>(value: unknown, key = 'items'): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>)[key])) {
    return (value as Record<string, unknown>)[key] as T[];
  }
  return [];
}

export function asPaged<T>(value: unknown): { items: T[]; total: number } {
  const items = asList<T>(value);
  const total = value && typeof value === 'object' && typeof (value as { total?: unknown }).total === 'number'
    ? (value as { total: number }).total
    : items.length;
  return { items, total };
}

export const uuid = () => crypto.randomUUID();
