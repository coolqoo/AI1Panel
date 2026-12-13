import { posix } from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import type { CleanupItem, CleanupResult } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { AppError } from '../../lib/errors';
import { parseJson } from '../../lib/http';
import type { OnePanelClient } from '../../onepanel/client';
import { audited, uuid } from './_shared';

const preview = z.strictObject({ kind: z.enum(['images', 'volumes']) });
const execute = preview.extend({
  ticket: z.uuid(), confirmed: z.literal(true),
  ids: z.array(z.string().min(1).max(255)).min(1).max(20).refine((ids) => new Set(ids).size === ids.length),
});
type Kind = z.infer<typeof preview>['kind'];
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const container = z.object({
  containerID: z.string().regex(/^[a-f0-9]{64}$/), imageID: z.string().regex(/^(sha256:)?[a-f0-9]{64}$/),
});
const image = z.object({
  id: digest, tags: z.array(z.string().min(1)).nullable(), isPinned: z.boolean(), isUsed: z.boolean(),
  size: z.number().nonnegative(), createdAt: z.string().min(1),
});
const volume = z.object({ name: z.string().min(1), driver: z.string(), mountpoint: z.string() });
const mounts = z.array(z.object({
  Type: z.enum(['volume', 'bind', 'tmpfs', 'image', 'npipe', 'cluster']),
  Name: z.string().optional(), Source: z.string().optional(),
}));
const metadata = z.record(z.string(), z.string()).nullable();
const localVolume = z.object({
  Name: z.string(), Driver: z.literal('local'), Scope: z.literal('local'), ClusterVolume: z.undefined().optional(),
  CreatedAt: z.string(), Mountpoint: z.string(), Labels: metadata, Options: metadata,
});

function check(ok: unknown): asserts ok {
  if (!ok) throw new AppError('PANEL_ERROR', 'containers.cleanup.incomplete');
}

// Unlike the normal list view, never interpret missing/truncated data as no references.
async function all<T>(panel: OnePanelClient, path: string, params: object, schema: z.ZodType<T>, key: (item: T) => string) {
  const rows: T[] = [];
  const pageSize = 100;
  const pageData = z.object({ total: z.number().int().min(0).max(2000), items: z.array(schema).nullable() });
  let total;
  do {
    const reply = pageData.safeParse(await panel.post('/containers/' + path, { ...params, page: rows.length / pageSize + 1, pageSize }));
    check(reply.success);
    total ??= reply.data.total;
    const items = reply.data.items ?? [];
    check(total === reply.data.total && items.length === Math.min(pageSize, total - rows.length));
    rows.push(...items);
  } while (rows.length < total);
  check(new Set(rows.map(key)).size === total);
  return rows;
}

function resources(panel: OnePanelClient, kind: Kind): Promise<(z.infer<typeof image> | z.infer<typeof volume>)[]> {
  return kind === 'images'
    ? all(panel, 'image/search', { name: '', orderBy: 'createdAt', order: 'null' }, image, (v) => v.id)
    : all(panel, 'volume/search', { info: '' }, volume, (v) => v.name);
}

async function inspect(panel: OnePanelClient, type: string, id: string): Promise<unknown> {
  const data = await panel.post('/containers/inspect', { type, id });
  if (typeof data !== 'string') return data;
  try { return JSON.parse(data); } catch { throw new AppError('PANEL_ERROR', 'containers.cleanup.incomplete'); }
}

async function each<T>(rows: T[], fn: (row: T) => Promise<void>) {
  for (let i = 0; i < rows.length; i += 6) await Promise.all(rows.slice(i, i + 6).map(fn));
}

type MountCache = Map<string, z.infer<typeof mounts>>;
async function scan(panel: OnePanelClient, kind: Kind, only?: string, cache: MountCache = new Map()) {
  const containers = await all(panel, 'search', {
    state: 'all', excludeAppStore: false, filters: '', name: '', orderBy: 'name', order: 'ascending',
  }, container, (v) => v.containerID);
  const names = new Set<string>();
  const binds: string[] = [];
  await each(containers, async ({ containerID }) => {
    // Docker mount declarations are immutable for a given container ID. Cache only within this batch.
    let list = cache.get(containerID);
    if (!list) {
      const result = z.object({ Id: z.literal(containerID), Mounts: mounts }).safeParse(await inspect(panel, 'container', containerID));
      check(result.success);
      list = result.data.Mounts;
      cache.set(containerID, list);
    }
    for (const m of list) {
      if (kind === 'volumes' && m.Type === 'cluster') throw new AppError('PANEL_ERROR', 'containers.cleanup.swarm');
      if (kind === 'images' && m.Type === 'image') throw new AppError('PANEL_ERROR', 'containers.cleanup.imageMount');
      if (m.Type === 'volume') { check(m.Name); names.add(m.Name); }
      if (m.Type === 'bind') { check(m.Source && m.Source.startsWith('/')); binds.push(posix.resolve(m.Source)); }
    }
  });
  const rows = await resources(panel, kind);
  const items: CleanupItem[] = [];
  if (kind === 'images') {
    const used = new Set(containers.map((v) => v.imageID.replace(/^sha256:/, '')));
    for (const row of rows) {
      if (!('id' in row) || (only && row.id !== only) || row.isUsed || row.isPinned || used.has(row.id.slice(7))) continue;
      if ((row.tags?.length ?? 0) > 1) continue;
      items.push({ id: row.id, tag: row.tags?.[0], size: row.size, createdAt: row.createdAt });
    }
  } else {
    // 1Panel's volume delete always sets Docker's purge-on-error flag. Never target
    // a swarm manager (which can also remove a cluster volume), plugins or managed volumes.
    const daemon = await panel.get<{ isSwarm: boolean; version: string }>('/containers/daemonjson');
    if (daemon?.isSwarm !== false || !/^\d+\./.test(daemon.version)) throw new AppError('PANEL_ERROR', 'containers.cleanup.swarm');
    await each(rows, async (v) => {
      if (!('name' in v) || (only && v.name !== only) || v.driver !== 'local' || names.has(v.name)) return;
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/.test(v.name) || !v.mountpoint.startsWith('/')) return;
      const path = posix.resolve(v.mountpoint) + '/';
      if (binds.some((b) => (b + '/').startsWith(path) || path.startsWith(b.replace(/\/+$/, '') + '/'))) return;
      const result = localVolume.safeParse(await inspect(panel, 'volume', v.name));
      if (!result.success) return;
      const raw = result.data;
      if (raw.Name !== v.name || raw.Mountpoint !== v.mountpoint || !(Date.parse(raw.CreatedAt) > 0)) return;
      const labels = Object.keys(raw.Labels ?? {});
      if (labels.some((key) => key !== 'com.docker.volume.anonymous') || Object.keys(raw.Options ?? {}).length) return;
      items.push({ id: raw.Name, mountpoint: raw.Mountpoint, anonymous: labels.length > 0, createdAt: raw.CreatedAt });
    });
  }
  return { items: items.sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || a.id.localeCompare(b.id)), total: rows.length };
}

// Short-lived, single-use snapshots; only the ids are accepted back from the client.
const previews = new Map<string, { scope: string; expires: number; items: CleanupItem[] }>();
const scope = ({ node, session }: AppEnv['Variables'], kind: Kind) =>
  JSON.stringify([session.sessionId, node.id, node.url, node.updatedAt, kind]);

export const cleanupRoutes = new Hono<AppEnv>()
  .post('/preview', async (c) => {
    const { kind } = await parseJson(c, preview);
    const data = await scan(c.var.panel, kind);
    const ticket = uuid();
    for (const [id, value] of previews) if (value.expires <= Date.now() || previews.size >= 32) previews.delete(id);
    previews.set(ticket, { scope: scope(c.var, kind), expires: Date.now() + 300_000, items: data.items });
    return c.json({ ...data, ticket, node: { name: c.var.node.name, url: c.var.node.url } });
  })
  .post('/execute', async (c) => {
    const { kind, ids, ticket } = await parseJson(c, execute);
    const plan = previews.get(ticket);
    if (!plan || plan.scope !== scope(c.var, kind) || plan.expires <= Date.now() || ids.some((id) => !plan.items.some((v) => v.id === id))) {
      throw new AppError('CONFLICT', 'containers.cleanup.stale');
    }
    previews.delete(ticket);
    const panel = c.var.panel;
    const cache: MountCache = new Map();
    const results: CleanupResult[] = [];
    for (const id of ids) {
      let status: CleanupResult['status'] = 'changed';
      try {
        await audited(c, kind === 'images' ? 'image.cleanup' : 'volume.cleanup', id, async () => {
          const current = (await scan(panel, kind, id, cache)).items[0];
          const node = await c.var.deps.registry.getRow(c.var.node.id);
          if (node.updatedAt !== c.var.node.updatedAt || plan.expires <= Date.now() || c.var.session.expiresAt <= Date.now() || c.req.raw.signal.aborted ||
              JSON.stringify(current) !== JSON.stringify(plan.items.find((v) => v.id === id))) {
            throw new AppError('CONFLICT', 'containers.cleanup.stale');
          }
          status = 'unknown';
          // No taskID: 1Panel returns only after the image operation completes.
          const path = kind === 'images' ? '/containers/image/remove' : '/containers/volume/del';
          await panel.post(path, { names: [id], force: false }, { timeoutMs: 60_000 });
          check(!(await resources(panel, kind)).some((v) => ('id' in v ? v.id : v.name) === id));
          status = 'removed';
        });
      } catch { /* Keep the audited outcome for each target. Never retry a deletion. */ }
      results.push({ id, status });
    }
    return c.json({ results });
  });
