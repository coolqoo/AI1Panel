import { Hono } from 'hono';
import { z } from 'zod';
import type { OpFileInfo } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { AppError } from '../../lib/errors';
import { parseJson } from '../../lib/http';
import { FormData } from '../../onepanel/client';
import { OnePanelClient } from '../../onepanel/client';
import { audited } from './_shared';

const absPath = z.string().trim().min(1).refine((p) => p.startsWith('/'), 'path must be absolute');
const MAX_EDIT_BYTES = 2 * 1024 * 1024;

export const fileRoutes = new Hono<AppEnv>()
  .post('/list', async (c) => {
    const q = await parseJson(
      c,
      z.object({
        path: absPath,
        showHidden: z.boolean().default(false),
        search: z.string().max(200).default(''),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(1000).default(200),
      }),
    );
    const data = await c.var.panel.post<OpFileInfo>('/files/search', {
      ...q,
      expand: true,
      containSub: false,
      dir: false,
      sortBy: 'name',
      sortOrder: 'ascending',
      isDetail: false,
    });
    return c.json(data);
  })
  .post('/content', async (c) => {
    const { path } = await parseJson(c, z.object({ path: absPath }));
    const file = await c.var.panel.post<OpFileInfo>('/files/content', { path, isDetail: false });
    if (file && file.size > MAX_EDIT_BYTES) throw new AppError('VALIDATION', 'files.tooLarge');
    return c.json({ path, content: file?.content ?? '', size: file?.size ?? 0 });
  })
  .post('/save', async (c) => {
    const body = await parseJson(c, z.object({ path: absPath, content: z.string() }));
    await audited(c, 'file.save', body.path, () => c.var.panel.post('/files/save', body));
    return c.json({ ok: true });
  })
  .post('/create', async (c) => {
    const body = await parseJson(c, z.object({ path: absPath, isDir: z.boolean().default(false), content: z.string().default('') }));
    await audited(c, body.isDir ? 'file.mkdir' : 'file.create', body.path, () =>
      c.var.panel.post('/files', { ...body, mode: body.isDir ? 0o755 : 0o644, isLink: false, isSymlink: false, linkPath: '', sub: false }),
    );
    return c.json({ ok: true });
  })
  .post('/rename', async (c) => {
    const body = await parseJson(c, z.object({ oldName: absPath, newName: absPath }));
    await audited(c, 'file.rename', `${body.oldName} -> ${body.newName}`, () => c.var.panel.post('/files/rename', body));
    return c.json({ ok: true });
  })
  .post('/delete', async (c) => {
    const { items } = await parseJson(c, z.object({ items: z.array(z.object({ path: absPath, isDir: z.boolean() })).min(1).max(200) }));
    await audited(c, 'file.delete', items.map((i) => i.path).join(', '), async () => {
      for (const item of items) await c.var.panel.post('/files/del', { ...item, forceDelete: false });
    });
    return c.json({ ok: true });
  })
  .post('/mode', async (c) => {
    const body = await parseJson(c, z.object({ path: absPath, mode: z.string().regex(/^[0-7]{3,4}$/), sub: z.boolean().default(false) }));
    await audited(c, 'file.chmod', `${body.path} ${body.mode}`, () =>
      c.var.panel.post('/files/mode', { path: body.path, mode: Number.parseInt(body.mode, 8), sub: body.sub, isDir: false }),
    );
    return c.json({ ok: true });
  })
  .post('/compress', async (c) => {
    const body = await parseJson(
      c,
      z.object({ files: z.array(absPath).min(1), dst: absPath, name: z.string().min(1), type: z.enum(['tar.gz', 'zip', 'tar']).default('tar.gz') }),
    );
    await audited(c, 'file.compress', `${body.dst}/${body.name}`, () =>
      c.var.panel.post('/files/compress', { ...body, replace: false, secret: '' }, { timeoutMs: 300_000 }),
    );
    return c.json({ ok: true });
  })
  .post('/decompress', async (c) => {
    const body = await parseJson(c, z.object({ path: absPath, dst: absPath, type: z.string().min(1) }));
    await audited(c, 'file.decompress', body.path, () =>
      c.var.panel.post('/files/decompress', { ...body, secret: '' }, { timeoutMs: 300_000 }),
    );
    return c.json({ ok: true });
  })
  .get('/download', async (c) => {
    const path = c.req.query('path');
    if (!path || !path.startsWith('/')) throw new AppError('VALIDATION', 'path must be absolute');
    const res = await c.var.panel.raw('GET', '/files/download', { query: { path }, timeoutMs: 6 * 3600_000, headers: { Accept: '*/*' } });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || type.includes('application/json')) {
      await OnePanelClient.unwrap(res);
      throw new AppError('PANEL_ERROR', 'download failed');
    }
    const name = path.split('/').pop() || 'download';
    const headers = new Headers({
      'Content-Type': type || 'application/octet-stream',
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename*=utf-8''${encodeURIComponent(name)}`,
    });
    const len = res.headers.get('content-length');
    if (len) headers.set('Content-Length', len);
    return new Response(res.body as ReadableStream, { status: 200, headers });
  })
  .post('/upload', async (c) => {
    const form = await c.req.formData();
    const dir = String(form.get('path') ?? '');
    if (!dir.startsWith('/')) throw new AppError('VALIDATION', 'path must be absolute');
    const files = form.getAll('file').filter((f): f is File => typeof f !== 'string');
    if (!files.length) throw new AppError('VALIDATION', 'no file');
    await audited(c, 'file.upload', `${dir} (${files.map((f) => f.name).join(', ')})`, async () => {
      for (const file of files) {
        const upstream = new FormData();
        upstream.append('file', file, file.name);
        upstream.append('path', dir);
        upstream.append('overwrite', 'true');
        await c.var.panel.request('POST', '/files/upload', { form: upstream, timeoutMs: 3600_000 });
      }
    });
    return c.json({ ok: true, count: files.length });
  });
