import { Hono } from 'hono';
import type { OpTerminalHost } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { asList } from './_shared';

export const terminalRoutes = new Hono<AppEnv>().get('/hosts', async (c) => {
  try {
    const data = await c.var.panel.post('/hosts/search', { page: 1, pageSize: 200, info: '' });
    const hosts = asList<OpTerminalHost>(data).map((h) => ({
      id: h.id,
      name: h.name,
      addr: h.addr,
      port: h.port,
      user: h.user,
      groupBelong: h.groupBelong,
      description: h.description,
    }));
    return c.json(hosts);
  } catch {
    // older panels expose hosts differently; an empty list keeps the local terminal usable
    return c.json([] as OpTerminalHost[]);
  }
});
