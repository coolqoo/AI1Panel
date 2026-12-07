import { Hono } from 'hono';
import { z } from 'zod';
import type { OpCronjob, OpCronjobRecord } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { AppError } from '../../lib/errors';
import { parseJson } from '../../lib/http';
import { asPaged, audited, pagedSearch, pageSchema } from './_shared';

const shellInput = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(100),
  spec: z.string().trim().min(9).max(100),
  script: z.string().min(1),
  timeout: z.number().int().min(1).max(86_400 * 7).default(3600),
  retainCopies: z.number().int().min(1).max(1000).default(7),
});

const SHELL_DEFAULTS = {
  type: 'shell',
  groupID: 0,
  specCustom: true,
  executor: 'bash',
  scriptMode: 'input',
  command: '',
  containerName: '',
  user: 'root',
  scriptID: 0,
  appID: '',
  website: '',
  exclusionRules: '',
  dbType: '',
  dbName: '',
  url: '',
  urlItems: [],
  isDir: false,
  sourceDir: '',
  sourceAccountIDs: '',
  downloadAccountID: 0,
  retryTimes: 0,
  ignoreErr: false,
  secret: '',
  args: '',
  alertCount: 0,
  alertTitle: '',
  alertMethod: '',
};

export const cronjobRoutes = new Hono<AppEnv>()
  .post('/search', async (c) => {
    const q = await parseJson(c, pagedSearch);
    const data = await c.var.panel.post('/cronjobs/search', { ...q, groupIDs: [], orderBy: 'createdAt', order: 'null' });
    return c.json(asPaged<OpCronjob>(data));
  })
  .post('/status', async (c) => {
    const body = await parseJson(c, z.object({ id: z.number().int().positive(), status: z.enum(['Enable', 'Disable']), name: z.string().default('') }));
    await audited(c, `cronjob.${body.status.toLowerCase()}`, body.name || `#${body.id}`, () =>
      c.var.panel.post('/cronjobs/status', { id: body.id, status: body.status }),
    );
    return c.json({ ok: true });
  })
  .post('/handle', async (c) => {
    const body = await parseJson(c, z.object({ id: z.number().int().positive(), name: z.string().default('') }));
    await audited(c, 'cronjob.run', body.name || `#${body.id}`, () => c.var.panel.post('/cronjobs/handle', { id: body.id }));
    return c.json({ ok: true });
  })
  .post('/delete', async (c) => {
    const body = await parseJson(c, z.object({ ids: z.array(z.number().int().positive()).min(1), name: z.string().default('') }));
    await audited(c, 'cronjob.delete', body.name || body.ids.join(','), () =>
      c.var.panel.post('/cronjobs/del', { ids: body.ids, cleanData: false, cleanRemoteData: false }),
    );
    return c.json({ ok: true });
  })
  .post('/save', async (c) => {
    const input = await parseJson(c, shellInput);
    if (input.id) {
      const existing = await c.var.panel.post<OpCronjob & Record<string, unknown>>('/cronjobs/load/info', { id: input.id });
      if (existing && existing.type !== 'shell') throw new AppError('VALIDATION', 'cronjobs.editInPanel');
      await audited(c, 'cronjob.update', input.name, () =>
        c.var.panel.post('/cronjobs/update', { ...SHELL_DEFAULTS, ...existing, ...input, specCustom: true }),
      );
    } else {
      await audited(c, 'cronjob.create', input.name, () => c.var.panel.post('/cronjobs', { ...SHELL_DEFAULTS, ...input }));
    }
    return c.json({ ok: true });
  })
  .post('/records', async (c) => {
    const q = await parseJson(c, pageSchema.extend({ cronjobID: z.number().int().positive() }));
    const now = Date.now();
    const data = await c.var.panel.post('/cronjobs/search/records', {
      ...q,
      startTime: new Date(now - 5 * 365 * 86_400_000).toISOString(),
      endTime: new Date(now + 86_400_000).toISOString(),
      status: '',
    });
    return c.json(asPaged<OpCronjobRecord>(data));
  })
  .post('/records/log', async (c) => {
    const { id } = await parseJson(c, z.object({ id: z.number().int().positive() }));
    const data = await c.var.panel.post<unknown>('/cronjobs/records/log', { id });
    return c.json({ content: typeof data === 'string' ? data : JSON.stringify(data ?? '', null, 2) });
  });
