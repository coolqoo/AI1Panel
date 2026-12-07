import { Hono } from 'hono';
import { z } from 'zod';
import type { OpAppInstalled, OpAppItem, OpAppTag } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { parseJson } from '../../lib/http';
import { asList, asPaged, audited, pageSchema, uuid } from './_shared';

export const appRoutes = new Hono<AppEnv>()
  .post('/installed', async (c) => {
    const q = await parseJson(c, pageSchema.extend({ name: z.string().trim().max(200).default('') }));
    const data = await c.var.panel.post('/apps/installed/search', {
      ...q,
      type: '',
      tags: [],
      update: false,
      unused: false,
      all: false,
      sync: false,
      checkUpdate: false,
      appStore: false,
    });
    return c.json(asPaged<OpAppInstalled>(data));
  })
  .post('/installed/op', async (c) => {
    const body = await parseJson(
      c,
      z.object({
        installId: z.number().int().positive(),
        operate: z.enum(['start', 'stop', 'restart', 'rebuild', 'sync', 'delete']),
        name: z.string().default(''),
      }),
    );
    await audited(c, `app.${body.operate}`, body.name || `#${body.installId}`, () =>
      c.var.panel.post(
        '/apps/installed/op',
        {
          installId: body.installId,
          operate: body.operate,
          forceDelete: false,
          deleteBackup: false,
          deleteDB: false,
          deleteImage: false,
          backup: false,
          pullImage: false,
          taskID: uuid(),
        },
        { timeoutMs: 120_000 },
      ),
    );
    return c.json({ ok: true });
  })
  .post('/store', async (c) => {
    const q = await parseJson(
      c,
      pageSchema.extend({ name: z.string().trim().max(200).default(''), tags: z.array(z.string()).default([]) }),
    );
    const data = await c.var.panel.post('/apps/search', { ...q, type: '', recommend: false, resource: 'all', showCurrentArch: false });
    return c.json(asPaged<OpAppItem>(data));
  })
  .get('/tags', async (c) => c.json(asList<OpAppTag>(await c.var.panel.get('/apps/tags'))));
