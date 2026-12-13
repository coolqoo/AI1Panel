import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { OpCompose, OpContainer, OpContainerStats, OpFileInfo, OpImage, OpNetwork, OpVolume } from '@ai1panel/shared';
import type { AppEnv } from '../../app-context';
import { AppError } from '../../lib/errors';
import { parseJson } from '../../lib/http';
import { OnePanelClient } from '../../onepanel/client';
import { asList, asPaged, audited, pagedSearch, pageSchema, uuid } from './_shared';
import { cleanupRoutes } from './cleanup';

const containerSearch = pageSchema.extend({
  name: z.string().trim().max(200).default(''),
  state: z.enum(['all', 'created', 'running', 'paused', 'restarting', 'removing', 'exited', 'dead']).default('all'),
});
const operateSchema = z.object({
  names: z.array(z.string().min(1)).min(1).max(100),
  operation: z.enum(['start', 'stop', 'restart', 'kill', 'pause', 'unpause', 'remove']),
});
const containerUpgrade = z.object({
  names: z.array(z.string().trim().min(1)).min(1).max(100),
  image: z.string().trim().min(1).max(300),
  forcePull: z.boolean().default(false),
});
const composeOperate = z.object({
  name: z.string().min(1),
  path: z.string().default(''),
  operation: z.enum(['up', 'start', 'restart', 'stop', 'down', 'delete', 'rebuild']),
  forcePull: z.boolean().default(false),
});
const composeUpdate = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
  content: z.string().min(1),
  env: z.string().default(''),
  forcePull: z.boolean().default(false),
});
const namesSchema = z.object({ names: z.array(z.string().min(1)).min(1), force: z.boolean().default(false) });

/** decode a 1Panel log frame (base64 text); fall back to raw text */
export function decodeLogFrame(data: string): string {
  const trimmed = data.trim();
  if (trimmed && /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) && trimmed.length % 4 === 0) {
    try {
      return Buffer.from(trimmed, 'base64').toString('utf8');
    } catch {
      return data;
    }
  }
  return data;
}

export const containerRoutes = new Hono<AppEnv>()
  .route('/cleanup', cleanupRoutes)
  // ---------- containers ----------
  .post('/search', async (c) => {
    const q = await parseJson(c, containerSearch);
    const data = await c.var.panel.post('/containers/search', {
      ...q,
      orderBy: 'createdAt',
      order: 'null',
      filters: '',
      excludeAppStore: false,
    });
    return c.json(asPaged<OpContainer>(data));
  })
  .get('/stats', async (c) => c.json(asList<OpContainerStats>(await c.var.panel.get('/containers/list/stats'))))
  .post('/operate', async (c) => {
    const body = await parseJson(c, operateSchema);
    await audited(c, `container.${body.operation}`, body.names.join(', '), () =>
      c.var.panel.post('/containers/operate', { ...body, taskID: uuid() }, { timeoutMs: 60_000 }),
    );
    return c.json({ ok: true });
  })
  .post('/upgrade', async (c) => {
    const body = await parseJson(c, containerUpgrade);
    await audited(c, 'container.upgrade', `${body.names.join(', ')} -> ${body.image}`, () =>
      c.var.panel.post('/containers/upgrade', { ...body, taskID: uuid() }, { timeoutMs: 120_000 }),
    );
    return c.json({ ok: true });
  })
  .get('/inspect', async (c) => {
    const id = c.req.query('id');
    if (!id) throw new AppError('VALIDATION', 'id is required');
    const data = await c.var.panel.post<string | object>('/containers/inspect', { id, type: 'container' });
    return c.json({ content: typeof data === 'string' ? data : JSON.stringify(data, null, 2) });
  })
  /** SSE bridge: 1Panel base64 frames -> `log` events carrying JSON strings */
  .get('/logs', async (c) => {
    const container = c.req.query('container') ?? '';
    const compose = c.req.query('compose') ?? '';
    if (!container && !compose) throw new AppError('VALIDATION', 'container or compose is required');
    const follow = c.req.query('follow') !== 'false';
    const tail = c.req.query('tail') ?? '200';
    const timestamp = c.req.query('timestamps') === 'true';
    const upstreamAbort = new AbortController();
    const res = await c.var.panel.raw('GET', '/containers/search/log', {
      query: { container, compose: compose || undefined, since: 'all', follow, tail, timestamp },
      headers: { Accept: 'text/event-stream' },
      timeoutMs: follow ? 6 * 3600_000 : 60_000,
      signal: upstreamAbort.signal,
    });
    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      await OnePanelClient.unwrap(res);
      throw new AppError('PANEL_ERROR', 'panel did not return a log stream');
    }
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => upstreamAbort.abort());
      const ping = setInterval(() => void stream.writeSSE({ event: 'ping', data: '' }).catch(() => undefined), 25_000);
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        await stream.writeSSE({ event: 'open', data: '' });
        for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
          buffer += decoder.decode(chunk, { stream: true });
          let idx: number;
          while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
            let event = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split(/\r?\n/)) {
              if (!line || line.startsWith(':')) continue;
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
            }
            if (!dataLines.length && event === 'message') continue;
            const data = dataLines.join('\n');
            if (event === 'message') await stream.writeSSE({ event: 'log', data: JSON.stringify(decodeLogFrame(data)) });
            else if (event === 'error') await stream.writeSSE({ event: 'panel-error', data: JSON.stringify(data) });
            else if (event === 'container-missing') await stream.writeSSE({ event: 'missing', data: '{}' });
            else if (event === 'complete') await stream.writeSSE({ event: 'end', data: '{}' });
          }
        }
        await stream.writeSSE({ event: 'end', data: '{}' });
      } catch (err) {
        if (!upstreamAbort.signal.aborted) {
          await stream.writeSSE({ event: 'panel-error', data: JSON.stringify(err instanceof Error ? err.message : String(err)) }).catch(() => undefined);
        }
      } finally {
        clearInterval(ping);
        upstreamAbort.abort();
      }
    });
  })

  // ---------- compose ----------
  .post('/compose/search', async (c) => {
    const q = await parseJson(c, pagedSearch);
    return c.json(asPaged<OpCompose>(await c.var.panel.post('/containers/compose/search', q)));
  })
  .post('/compose/operate', async (c) => {
    const body = await parseJson(c, composeOperate);
    const action = body.operation === 'rebuild' && body.forcePull ? 'compose.rebuildPull' : `compose.${body.operation}`;
    await audited(c, action, body.name, () =>
      c.var.panel.post(
        '/containers/compose/operate',
        { ...body, taskID: uuid(), withFile: body.operation === 'delete', force: false },
        { timeoutMs: 120_000 },
      ),
    );
    return c.json({ ok: true });
  })
  .get('/compose/content', async (c) => {
    const path = c.req.query('path');
    if (!path) throw new AppError('VALIDATION', 'path is required');
    const file = await c.var.panel.post<OpFileInfo>('/files/content', { path, isDetail: false });
    return c.json({ path, content: file?.content ?? '' });
  })
  .post('/compose/update', async (c) => {
    const body = await parseJson(c, composeUpdate);
    await audited(c, 'compose.update', body.name, () =>
      c.var.panel.post('/containers/compose/update', { ...body, taskID: uuid() }, { timeoutMs: 120_000 }),
    );
    return c.json({ ok: true });
  })

  // ---------- images ----------
  .post('/images/search', async (c) => {
    const q = await parseJson(c, pagedSearch);
    return c.json(asPaged<OpImage>(await c.var.panel.post('/containers/image/search', { ...q, orderBy: 'createdAt', order: 'null' })));
  })
  .post('/images/pull', async (c) => {
    const { image } = await parseJson(c, z.object({ image: z.string().trim().min(1).max(300) }));
    await audited(c, 'image.pull', image, () => c.var.panel.post('/containers/image/pull', { repoID: 0, imageName: [image], taskID: uuid() }));
    return c.json({ ok: true });
  })
  .post('/images/remove', async (c) => {
    const body = await parseJson(c, namesSchema);
    await audited(c, 'image.remove', body.names.join(', '), () => c.var.panel.post('/containers/image/remove', { ...body, taskID: uuid() }));
    return c.json({ ok: true });
  })

  // ---------- networks / volumes ----------
  .post('/networks/search', async (c) => {
    const q = await parseJson(c, pagedSearch);
    return c.json(asPaged<OpNetwork>(await c.var.panel.post('/containers/network/search', q)));
  })
  .post('/networks/remove', async (c) => {
    const body = await parseJson(c, namesSchema);
    await audited(c, 'network.remove', body.names.join(', '), () => c.var.panel.post('/containers/network/del', body));
    return c.json({ ok: true });
  })
  .post('/volumes/search', async (c) => {
    const q = await parseJson(c, pagedSearch);
    return c.json(asPaged<OpVolume>(await c.var.panel.post('/containers/volume/search', q)));
  })
  .post('/volumes/remove', async (c) => {
    const body = await parseJson(c, namesSchema);
    await audited(c, 'volume.remove', body.names.join(', '), () => c.var.panel.post('/containers/volume/del', body));
    return c.json({ ok: true });
  });
