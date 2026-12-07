import { Hono } from 'hono';
import { z } from 'zod';
import type { OpLoginLog, OpOperationLog } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { parseJson } from '../../lib/http';
import { asList, asPaged, audited, pagedSearch } from './_shared';

export const logRoutes = new Hono<AppEnv>()
  .post('/operation', async (c) => {
    const q = await parseJson(c, pagedSearch);
    const data = await c.var.panel.post('/core/logs/operation', { page: q.page, pageSize: q.pageSize, source: '', status: '', node: '', operation: q.info });
    return c.json(asPaged<OpOperationLog>(data));
  })
  .post('/login', async (c) => {
    const q = await parseJson(c, pagedSearch);
    const data = await c.var.panel.post('/core/logs/login', { page: q.page, pageSize: q.pageSize, info: q.info, status: '' });
    return c.json(asPaged<OpLoginLog>(data));
  })
  .get('/system/files', async (c) => c.json(asList<string>(await c.var.panel.get('/logs/system/files'))))
  .post('/system/read', async (c) => {
    const { name } = await parseJson(c, z.object({ name: z.string().min(1).max(300) }));
    const data = await c.var.panel.post<unknown>('/logs/system/read', { name, page: 1, pageSize: 2000, latest: true });
    let content = '';
    if (typeof data === 'string') content = data;
    else if (data && typeof data === 'object') {
      const d = data as { content?: unknown; lines?: unknown };
      if (typeof d.content === 'string') content = d.content;
      else if (Array.isArray(d.lines)) content = d.lines.join('\n');
    }
    return c.json({ name, content });
  })
  .post('/clean', async (c) => {
    const { logType } = await parseJson(c, z.object({ logType: z.enum(['operation', 'login']) }));
    await audited(c, 'logs.clean', logType, () => c.var.panel.post('/core/logs/clean', { logType }));
    return c.json({ ok: true });
  });
