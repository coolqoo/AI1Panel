import { Hono } from 'hono';
import { z } from 'zod';
import type { OpAppInstalled, OpAppItem, OpAppTag, OpAppVersion } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { parseJson } from '../../lib/http';
import { asList, asPaged, audited, pageSchema, uuid } from './_shared';

const appOperateSchema = z
  .object({
    installId: z.number().int().positive(),
    operate: z.enum(['start', 'stop', 'restart', 'rebuild', 'sync', 'upgrade', 'delete']),
    name: z.string().default(''),
    detailId: z.number().int().positive().optional(),
    targetVersion: z.string().trim().max(120).optional(),
    dockerCompose: z.string().optional(),
    backup: z.boolean().default(false),
    pullImage: z.boolean().default(false),
    deleteImage: z.boolean().default(false),
  })
  .refine((v) => v.operate !== 'upgrade' || v.detailId !== undefined, {
    message: 'detailId is required for upgrade',
  });

export const appRoutes = new Hono<AppEnv>()
  .post('/installed', async (c) => {
    const q = await parseJson(
      c,
      pageSchema.extend({
        name: z.string().trim().max(200).default(''),
        update: z.boolean().default(false),
      }),
    );
    const data = await c.var.panel.post('/apps/installed/search', {
      ...q,
      type: '',
      tags: [],
      unused: false,
      all: false,
      sync: false,
      checkUpdate: true,
      appStore: false,
    });
    return c.json(asPaged<OpAppInstalled>(data));
  })
  .post('/installed/update/versions', async (c) => {
    const body = await parseJson(
      c,
      z.object({
        appInstallId: z.number().int().positive(),
        updateVersion: z.string().trim().max(120).optional(),
      }),
    );
    const data = await c.var.panel.post('/apps/installed/update/versions', {
      appInstallID: body.appInstallId,
      ...(body.updateVersion ? { updateVersion: body.updateVersion } : {}),
    });
    return c.json(asList<OpAppVersion>(data));
  })
  .post('/installed/op', async (c) => {
    const body = await parseJson(c, appOperateSchema);
    const target =
      body.operate === 'upgrade' && body.targetVersion
        ? `${body.name || `#${body.installId}`} -> ${body.targetVersion}`
        : body.name || `#${body.installId}`;
    await audited(c, `app.${body.operate}`, target, () =>
      c.var.panel.post(
        '/apps/installed/op',
        {
          installId: body.installId,
          operate: body.operate,
          detailId: body.detailId ?? 0,
          dockerCompose: body.dockerCompose ?? '',
          forceDelete: false,
          deleteBackup: false,
          deleteDB: false,
          deleteImage: body.deleteImage,
          backup: body.backup,
          pullImage: body.pullImage,
          taskID: uuid(),
        },
        { timeoutMs: 120_000 },
      ),
    );
    return c.json({ ok: true });
  })
  .post('/sync/remote', async (c) => {
    await audited(c, 'app.storeSync', 'appstore', () =>
      c.var.panel.post('/apps/sync/remote', { taskID: uuid() }, { timeoutMs: 120_000 }),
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
