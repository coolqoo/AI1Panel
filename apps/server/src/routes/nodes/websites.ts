import { Hono } from 'hono';
import { z } from 'zod';
import type { OpFileInfo, OpSsl, OpWebsite, OpWebsiteLog } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { intParam, parseJson } from '../../lib/http';
import { asPaged, audited, pageSchema } from './_shared';

const siteSearch = pageSchema.extend({ name: z.string().trim().max(200).default('') });
const sslSearch = pageSchema.extend({ domain: z.string().trim().max(200).default('') });

export const websiteRoutes = new Hono<AppEnv>()
  .post('/search', async (c) => {
    const q = await parseJson(c, siteSearch);
    const data = await c.var.panel.post('/websites/search', { ...q, orderBy: 'createdAt', order: 'null', websiteGroupId: 0, type: '' });
    return c.json(asPaged<OpWebsite>(data));
  })
  .post('/:id/operate', async (c) => {
    const id = intParam(c.req.param('id'));
    const { operate, name } = await parseJson(c, z.object({ operate: z.enum(['start', 'stop']), name: z.string().default('') }));
    await audited(c, `website.${operate}`, name || `#${id}`, () => c.var.panel.post('/websites/operate', { id, operate }));
    return c.json({ ok: true });
  })
  .post('/:id/delete', async (c) => {
    const id = intParam(c.req.param('id'));
    const { name } = await parseJson(c, z.object({ name: z.string().default('') }));
    await audited(c, 'website.delete', name || `#${id}`, () =>
      c.var.panel.post('/websites/del', { id, deleteApp: false, deleteBackup: false, forceDelete: false, deleteDB: false }, { timeoutMs: 60_000 }),
    );
    return c.json({ ok: true });
  })
  .get('/:id/nginx', async (c) => {
    const id = intParam(c.req.param('id'));
    const file = await c.var.panel.get<OpFileInfo>(`/websites/${id}/config/openresty`);
    return c.json({ path: file?.path ?? '', content: file?.content ?? '' });
  })
  .post('/:id/nginx', async (c) => {
    const id = intParam(c.req.param('id'));
    const { content, name } = await parseJson(c, z.object({ content: z.string().min(1), name: z.string().default('') }));
    await audited(c, 'website.nginx.update', name || `#${id}`, () => c.var.panel.post('/websites/nginx/update', { id, content }));
    return c.json({ ok: true });
  })
  .post('/:id/log', async (c) => {
    const id = intParam(c.req.param('id'));
    const q = await parseJson(
      c,
      z.object({ logType: z.enum(['access.log', 'error.log']), page: z.number().int().min(1).default(1), pageSize: z.number().int().min(1).max(5000).default(500) }),
    );
    return c.json(await c.var.panel.post<OpWebsiteLog>('/websites/log/search', { id, ...q }));
  })

  // ---------- certificates ----------
  .post('/ssl/search', async (c) => {
    const q = await parseJson(c, sslSearch);
    const data = await c.var.panel.post('/websites/ssl/search', { ...q, orderBy: 'expire_date', order: 'ascending' });
    return c.json(asPaged<OpSsl>(data));
  })
  .post('/ssl/:id/renew', async (c) => {
    const id = intParam(c.req.param('id'));
    const { name } = await parseJson(c, z.object({ name: z.string().default('') }));
    await audited(c, 'ssl.renew', name || `#${id}`, () => c.var.panel.post('/websites/ssl/obtain', { ID: id, skipDNSCheck: false, nameservers: [] }));
    return c.json({ ok: true });
  })
  .post('/ssl/upload', async (c) => {
    const body = await parseJson(
      c,
      z.object({ certificate: z.string().min(1), privateKey: z.string().min(1), description: z.string().max(200).default('') }),
    );
    await audited(c, 'ssl.upload', body.description || 'certificate', () =>
      c.var.panel.post('/websites/ssl/upload', { ...body, type: 'paste', sslID: 0, privateKeyPath: '', certificatePath: '' }),
    );
    return c.json({ ok: true });
  })
  .post('/ssl/delete', async (c) => {
    const { ids, name } = await parseJson(c, z.object({ ids: z.array(z.number().int().positive()).min(1), name: z.string().default('') }));
    await audited(c, 'ssl.delete', name || ids.join(','), () => c.var.panel.post('/websites/ssl/del', { ids }));
    return c.json({ ok: true });
  });
