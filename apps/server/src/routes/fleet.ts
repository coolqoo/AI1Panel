import { Hono } from 'hono';
import { groupInputSchema, serverInputSchema, serverTestSchema, type FleetOverview } from '@ai1panel/shared';
import type { AppEnv } from '../app-context';
import { AppError } from '../lib/errors';
import { clientIp, intParam, parseJson } from '../lib/http';
import { testConnection } from '../services/fleet-poller';

export const fleetRoutes = new Hono<AppEnv>()
  .get('/overview', async (c) => {
    const { registry, poller } = c.var.deps;
    const [nodes, groups] = await Promise.all([registry.list(), registry.listGroups()]);
    const body: FleetOverview = {
      nodes: nodes.map((node) => ({ node, heartbeat: poller.get(node.id) })),
      groups,
      summary: poller.summarize(nodes.map((n) => n.id)),
      pollIntervalMs: poller.intervalMs,
      generatedAt: new Date().toISOString(),
    };
    return c.json(body);
  })
  .post('/refresh', async (c) => {
    await c.var.deps.poller.refreshAll();
    return c.json({ ok: true });
  })
  .post('/nodes/:id/refresh', async (c) => {
    const heartbeat = await c.var.deps.poller.refreshNode(intParam(c.req.param('id')));
    return c.json(heartbeat);
  });

export const serverRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await c.var.deps.registry.list()))
  .get('/:id', async (c) => {
    const { registry } = c.var.deps;
    return c.json(registry.toNode(await registry.getRow(intParam(c.req.param('id')))));
  })
  .post('/', async (c) => {
    const input = await parseJson(c, serverInputSchema);
    const { registry, poller, audit } = c.var.deps;
    const node = await registry.create(input);
    await audit.record({ action: 'server.create', serverId: node.id, serverName: node.name, target: node.url, ip: clientIp(c) });
    void poller.refreshNode(node.id).catch(() => undefined);
    return c.json(node, 201);
  })
  .put('/:id', async (c) => {
    const id = intParam(c.req.param('id'));
    const input = await parseJson(c, serverInputSchema);
    const { registry, poller, audit } = c.var.deps;
    const node = await registry.update(id, input);
    await audit.record({ action: 'server.update', serverId: node.id, serverName: node.name, target: node.url, ip: clientIp(c) });
    void poller.refreshNode(node.id).catch(() => undefined);
    return c.json(node);
  })
  .delete('/:id', async (c) => {
    const id = intParam(c.req.param('id'));
    const { registry, poller, audit } = c.var.deps;
    const row = await registry.remove(id);
    poller.forget(id);
    await audit.record({ action: 'server.delete', serverId: id, serverName: row.name, target: row.url, ip: clientIp(c) });
    return c.json({ ok: true });
  })
  .post('/test', async (c) => {
    const input = await parseJson(c, serverTestSchema);
    const { registry } = c.var.deps;
    let apiKey = input.apiKey;
    if (!apiKey && input.id) apiKey = registry.decryptKey(await registry.getRow(input.id));
    if (!apiKey) throw new AppError('VALIDATION', 'server.validation.apiKeyRequired');
    const result = await testConnection({
      url: input.url,
      apiKey,
      authMode: input.authMode,
      resolvedAuthMode: null,
      allowInsecureTls: input.allowInsecureTls,
    });
    return c.json(result);
  });

export const groupRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await c.var.deps.registry.listGroups()))
  .post('/', async (c) => {
    const input = await parseJson(c, groupInputSchema);
    return c.json(await c.var.deps.registry.createGroup(input.name, input.sortOrder), 201);
  })
  .put('/:id', async (c) => {
    const input = await parseJson(c, groupInputSchema);
    return c.json(await c.var.deps.registry.updateGroup(intParam(c.req.param('id')), input.name, input.sortOrder));
  })
  .delete('/:id', async (c) => {
    await c.var.deps.registry.removeGroup(intParam(c.req.param('id')));
    return c.json({ ok: true });
  });
