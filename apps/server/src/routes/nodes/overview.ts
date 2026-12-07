import { Hono } from 'hono';
import type { OpDashboardBase, OpDashboardCurrent, OpProcess } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { AppError } from '../../lib/errors';
import { audited } from './_shared';

export const overviewRoutes = new Hono<AppEnv>()
  .get('/base', async (c) => c.json(await c.var.panel.get<OpDashboardBase>('/dashboard/base/default/default')))
  .get('/current', async (c) => c.json(await c.var.panel.get<OpDashboardCurrent>('/dashboard/current/default/default')))
  .get('/top/:by', async (c) => {
    const by = c.req.param('by');
    if (by !== 'cpu' && by !== 'mem') throw new AppError('VALIDATION', 'by must be cpu or mem');
    const list = await c.var.panel.get<OpProcess[] | null>(`/dashboard/current/top/${by}`);
    return c.json(list ?? []);
  })
  .post('/restart/:target', async (c) => {
    const target = c.req.param('target');
    const op = target === 'panel' ? '1panel' : target === 'system' ? 'system' : null;
    if (!op) throw new AppError('VALIDATION', 'target must be panel or system');
    await audited(c, `overview.restart.${target}`, op, () => c.var.panel.post(`/dashboard/system/restart/${op}`));
    return c.json({ ok: true });
  });
