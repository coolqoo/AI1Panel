import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import WebSocket from 'ws';
import type { FleetOverview, ServerNode } from '@ai1panel/shared';
import { createApp, createDeps } from '../src/app';
import { loadConfig } from '../src/config/env';
import { createTerminalUpgradeHandler } from '../src/ws/terminal-proxy';
import { DEFAULT_PROFILES, startMockPanel, type MockHandle } from '../src/dev/mock-1panel';
import { currentTotp } from '../src/security/totp';

let base = '';
let server: Server;
let cookie = '';
let mocks: MockHandle[] = [];
let dataDir = '';
let close: () => void = () => undefined;

async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; csrf?: boolean; auth?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.csrf !== false) headers['X-Requested-With'] = 'ai1panel';
  if (init.auth !== false && cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'), headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie?.startsWith('ai1p_session=')) cookie = setCookie.split(';')[0]!;
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

beforeAll(async () => {
  mocks = await Promise.all([startMockPanel(DEFAULT_PROFILES[0]!), startMockPanel(DEFAULT_PROFILES[1]!)]);
  dataDir = mkdtempSync(join(tmpdir(), 'ai1panel-test-'));
  const config = loadConfig({ dataDir, dbFile: join(dataDir, 'test.db'), masterKey: randomBytes(32), pollIntervalMs: 60_000, webDistDir: null, cookieSecure: false });
  const { deps, handle } = createDeps(config);
  const app = createApp(deps);
  server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }) as Server;
  const onUpgrade = createTerminalUpgradeHandler(deps);
  server.on('upgrade', (req, socket, head) => void onUpgrade(req, socket, head).then((h) => !h && socket.destroy()));
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    deps.poller.stop();
    handle.close();
  };
});

afterAll(async () => {
  await Promise.all(mocks.map((m) => m.close()));
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('auth lifecycle', () => {
  it('reports uninitialised state and blocks protected routes', async () => {
    const s = await api<{ initialized: boolean }>('/api/auth/status', { auth: false });
    expect(s.body.initialized).toBe(false);
    expect((await api('/api/servers')).status).toBe(401);
  });

  it('rejects weak passwords and missing CSRF header', async () => {
    expect((await api('/api/auth/setup', { body: { username: 'admin', password: 'short' } })).status).toBe(400);
    expect((await api('/api/auth/setup', { body: { username: 'admin', password: 'longenough123' }, csrf: false })).status).toBe(403);
  });

  it('sets up the admin, then logs in and out', async () => {
    const setup = await api('/api/auth/setup', { body: { username: 'admin', password: 'correct-horse-42' } });
    expect(setup.status).toBe(200);
    expect(cookie).toMatch(/^ai1p_session=/);
    expect((await api('/api/auth/setup', { body: { username: 'second', password: 'correct-horse-42' } })).status).toBe(409);
    await api('/api/auth/logout', { body: {} });
    cookie = '';
    expect((await api('/api/auth/login', { body: { username: 'admin', password: 'nope-nope-1' } })).status).toBe(401);
    const login = await api<{ needOtp: boolean }>('/api/auth/login', { body: { username: 'admin', password: 'correct-horse-42' } });
    expect(login.body.needOtp).toBe(false);
    expect((await api('/api/servers')).status).toBe(200);
  });

  it('enforces TOTP once enabled', async () => {
    const setup = await api<{ secret: string; qrDataUrl: string }>('/api/auth/2fa/setup', { body: {} });
    expect(setup.body.qrDataUrl.startsWith('data:image/png')).toBe(true);
    const enable = await api<{ recoveryCodes: string[] }>('/api/auth/2fa/enable', { body: { code: currentTotp(setup.body.secret) } });
    expect(enable.body.recoveryCodes).toHaveLength(8);

    const saved = cookie;
    cookie = '';
    const step1 = await api<{ needOtp: boolean }>('/api/auth/login', { body: { username: 'admin', password: 'correct-horse-42' } });
    expect(step1.body.needOtp).toBe(true);
    expect(cookie).toBe('');
    expect((await api('/api/auth/login', { body: { username: 'admin', password: 'correct-horse-42', otp: '123456' } })).status).toBe(401);
    const step2 = await api('/api/auth/login', { body: { username: 'admin', password: 'correct-horse-42', otp: enable.body.recoveryCodes[0] } });
    expect(step2.status).toBe(200);
    expect(cookie).not.toBe('');

    expect((await api('/api/auth/2fa/disable', { body: { password: 'correct-horse-42', code: currentTotp(setup.body.secret) } })).status).toBe(200);
    cookie = saved || cookie;
  });
});

describe('servers + fleet', () => {
  let hmacNode: ServerNode;
  let md5Node: ServerNode;

  it('tests connections and negotiates signatures', async () => {
    const ok = await api<{ ok: boolean; resolvedAuthMode: string; hostname: string }>('/api/servers/test', {
      body: { url: mocks[1]!.url, apiKey: DEFAULT_PROFILES[1]!.apiKey, authMode: 'auto' },
    });
    expect(ok.body.ok).toBe(true);
    expect(ok.body.resolvedAuthMode).toBe('md5');
    expect(ok.body.hostname).toBe('sg-edge-02');
    const bad = await api<{ ok: boolean; error: string }>('/api/servers/test', { body: { url: mocks[0]!.url, apiKey: 'wrong', authMode: 'auto' } });
    expect(bad.body.ok).toBe(false);
    expect(bad.body.error).toContain('PANEL_AUTH');
  });

  it('creates servers with encrypted, masked keys', async () => {
    const g = await api<{ id: number }>('/api/groups', { body: { name: '生产' } });
    hmacNode = (await api<ServerNode>('/api/servers', { body: { name: 'HK', url: mocks[0]!.url, apiKey: DEFAULT_PROFILES[0]!.apiKey, groupId: g.body.id, tags: ['prod'] } })).body;
    md5Node = (await api<ServerNode>('/api/servers', { body: { name: 'SG', url: mocks[1]!.url, apiKey: DEFAULT_PROFILES[1]!.apiKey } })).body;
    await api('/api/servers', { body: { name: 'Offline', url: 'http://127.0.0.1:1', apiKey: 'x' } });
    expect(hmacNode.apiKeyMasked).toBe('mock••••••••d-01');
    expect(JSON.stringify(hmacNode)).not.toContain(DEFAULT_PROFILES[0]!.apiKey);
  });

  it('aggregates heartbeats with per-node degradation and network rates', async () => {
    await api('/api/fleet/refresh', { body: {} });
    await new Promise((r) => setTimeout(r, 25));
    await api('/api/fleet/refresh', { body: {} });
    const o = (await api<FleetOverview>('/api/fleet/overview')).body;
    expect(o.summary.total).toBe(3);
    const byName = Object.fromEntries(o.nodes.map((n) => [n.node.name, n]));
    expect(byName.HK!.heartbeat.status).toBe('online');
    expect(byName.HK!.node.resolvedAuthMode).toBe('hmac-sha256');
    expect(byName.HK!.heartbeat.metrics!.netRxRate).toBeGreaterThan(0);
    expect(byName.HK!.heartbeat.metrics!.netTxRate).toBeGreaterThan(0);
    expect(byName.SG!.heartbeat.status).toBe('degraded');
    expect(byName.SG!.node.resolvedAuthMode).toBe('md5');
    expect(byName.SG!.heartbeat.metrics!.netRxRate).toBeGreaterThan(0);
    expect(byName.SG!.heartbeat.metrics!.netTxRate).toBeGreaterThan(0);
    expect(byName.Offline!.heartbeat.status).toBe('offline');
    expect(byName.HK!.heartbeat.info?.hostname).toBe('hk-prod-01');
    expect(o.summary.offline).toBe(1);
  });

  it('proxies node modules', async () => {
    const id = hmacNode.id;
    const overviewBase = await api<{ currentInfo: { netBytesRecv: number; netBytesSent: number; ioReadBytes: number } }>(`/api/nodes/${id}/overview/base`);
    expect(overviewBase.status).toBe(200);
    expect(overviewBase.body.currentInfo.netBytesRecv).toBeGreaterThan(0);
    expect(overviewBase.body.currentInfo.netBytesSent).toBeGreaterThan(0);
    expect(overviewBase.body.currentInfo.ioReadBytes).toBeGreaterThan(0);
    const overviewCur = await api<{ netBytesRecv: number; netBytesSent: number }>(`/api/nodes/${id}/overview/current`);
    expect(overviewCur.status).toBe(200);
    expect(overviewCur.body.netBytesRecv).toBeGreaterThan(overviewBase.body.currentInfo.netBytesRecv);
    expect(overviewCur.body.netBytesSent).toBeGreaterThan(overviewBase.body.currentInfo.netBytesSent);

    const cts = await api<{ items: { name: string; state: string; imageName: string }[]; total: number }>(`/api/nodes/${id}/containers/search`, { body: { page: 1, pageSize: 50 } });
    expect(cts.body.total).toBeGreaterThan(3);
    await api(`/api/nodes/${id}/containers/operate`, { body: { names: ['uptime-kuma'], operation: 'start' } });
    const after = await api<{ items: { name: string; state: string; imageName: string }[] }>(`/api/nodes/${id}/containers/search`, { body: { page: 1, pageSize: 50, name: 'uptime' } });
    expect(after.body.items[0]!.state).toBe('running');

    const upCt = await api(`/api/nodes/${id}/containers/upgrade`, {
      body: { names: ['uptime-kuma'], image: 'louislam/uptime-kuma:1.23.16', forcePull: true },
    });
    expect(upCt.status).toBe(200);
    const upgradedCt = await api<{ items: { name: string; imageName: string }[] }>(`/api/nodes/${id}/containers/search`, { body: { page: 1, pageSize: 50, name: 'uptime' } });
    expect(upgradedCt.body.items[0]!.imageName).toBe('louislam/uptime-kuma:1.23.16');

    const composes = await api<{ items: { name: string; path: string }[] }>(`/api/nodes/${id}/containers/compose/search`, { body: {} });
    const cp = composes.body.items[0]!;
    expect((await api(`/api/nodes/${id}/containers/compose/operate`, { body: { name: cp.name, path: cp.path, operation: 'rebuild', forcePull: true } })).status).toBe(200);
    expect((await api(`/api/nodes/${id}/containers/compose/update`, { body: { name: cp.name, path: cp.path, content: 'services:\n  prometheus:\n    image: prom/prometheus:v2.55.0\n', forcePull: true } })).status).toBe(200);

    const sites = await api<{ items: { id: number; primaryDomain: string }[] }>(`/api/nodes/${id}/websites/search`, { body: {} });
    const nginx = await api<{ content: string }>(`/api/nodes/${id}/websites/${sites.body.items[0]!.id}/nginx`);
    expect(nginx.body.content).toContain('server_name');

    const files = await api<{ items: { name: string }[] }>(`/api/nodes/${id}/files/list`, { body: { path: '/root', showHidden: true } });
    expect(files.body.items.map((f) => f.name)).toContain('deploy.sh');
    await api(`/api/nodes/${id}/files/save`, { body: { path: '/root/new.txt', content: 'hello' } });
    expect((await api<{ content: string }>(`/api/nodes/${id}/files/content`, { body: { path: '/root/new.txt' } })).body.content).toBe('hello');

    const form = new FormData();
    form.append('path', '/root');
    form.append('file', new Blob(['uploaded!']), 'up.txt');
    const up = await fetch(`${base}/api/nodes/${id}/files/upload`, { method: 'POST', body: form, headers: { Cookie: cookie, 'X-Requested-With': 'ai1panel' } });
    expect(up.status).toBe(200);
    const dl = await fetch(`${base}/api/nodes/${id}/files/download?path=/root/up.txt`, { headers: { Cookie: cookie } });
    expect(await dl.text()).toBe('uploaded!');

    const jobs = await api<{ items: { id: number; name: string }[] }>(`/api/nodes/${id}/cronjobs/search`, { body: {} });
    await api(`/api/nodes/${id}/cronjobs/save`, { body: { name: 'echo test', spec: '*/5 * * * *', script: 'echo hi' } });
    const jobs2 = await api<{ items: { id: number }[]; total: number }>(`/api/nodes/${id}/cronjobs/search`, { body: {} });
    expect(jobs2.body.total).toBe(jobs.body.items.length + 1);

    const apps = await api<{ items: { id: number; name: string; version: string; canUpdate: boolean }[] }>(`/api/nodes/${id}/apps/installed`, { body: {} });
    expect(apps.body.items.length).toBeGreaterThan(0);
    const updatable = await api<{ items: { id: number; name: string; version: string; canUpdate: boolean }[] }>(`/api/nodes/${id}/apps/installed`, { body: { update: true } });
    expect(updatable.body.items.length).toBeGreaterThan(0);
    const mysqlApp = updatable.body.items.find((a) => a.name === 'mysql')!;
    expect(mysqlApp.canUpdate).toBe(true);

    const versions = await api<{ detailId: number; version: string; dockerCompose: string }[]>(`/api/nodes/${id}/apps/installed/update/versions`, {
      body: { appInstallId: mysqlApp.id },
    });
    expect(versions.status).toBe(200);
    expect(versions.body.length).toBeGreaterThanOrEqual(2);
    expect(versions.body[0]!.dockerCompose).toContain('mysql:');

    const secondVer = versions.body[1]!;
    const switched = await api<{ detailId: number; version: string; dockerCompose: string }[]>(`/api/nodes/${id}/apps/installed/update/versions`, {
      body: { appInstallId: mysqlApp.id, updateVersion: secondVer.version },
    });
    expect(switched.body.find((v) => v.version === secondVer.version)!.dockerCompose).toContain(secondVer.version);

    // upgrade without detailId must fail validation
    expect((await api(`/api/nodes/${id}/apps/installed/op`, { body: { installId: mysqlApp.id, operate: 'upgrade', name: mysqlApp.name } })).status).toBe(400);

    const upApp = await api(`/api/nodes/${id}/apps/installed/op`, {
      body: {
        installId: mysqlApp.id,
        operate: 'upgrade',
        name: mysqlApp.name,
        detailId: versions.body[0]!.detailId,
        targetVersion: versions.body[0]!.version,
        backup: true,
        pullImage: true,
      },
    });
    expect(upApp.status).toBe(200);
    const appsAfter = await api<{ items: { id: number; name: string; version: string; canUpdate: boolean }[] }>(`/api/nodes/${id}/apps/installed`, { body: { name: 'mysql' } });
    expect(appsAfter.body.items[0]!.version).toBe(versions.body[0]!.version);
    expect(appsAfter.body.items[0]!.canUpdate).toBe(false);

    expect((await api(`/api/nodes/${id}/apps/sync/remote`, { body: {} })).status).toBe(200);

    const ops = await api<{ total: number }>(`/api/nodes/${id}/logs/operation`, { body: {} });
    expect(ops.body.total).toBeGreaterThan(0);

    // legacy md5 node works through the same routes
    const md5Sites = await api<{ total: number }>(`/api/nodes/${md5Node.id}/websites/search`, { body: {} });
    expect(md5Sites.status).toBe(200);
  });

  it('bridges container logs over SSE', async () => {
    const res = await fetch(`${base}/api/nodes/${hmacNode.id}/containers/logs?container=1Panel-mysql-c3d4&tail=5&follow=false`, { headers: { Cookie: cookie } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    const logs = [...text.matchAll(/event: log\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]!) as string);
    expect(logs).toHaveLength(5);
    expect(logs[0]).toContain('1Panel-mysql-c3d4');
    expect(text).toContain('event: end');
  });

  it('bridges the terminal WebSocket with signed upstream handshake', async () => {
    const wsUrl = `${base.replace('http', 'ws')}/api/nodes/${md5Node.id}/ws/terminal?kind=local&cols=80&rows=24`;
    const denied = new WebSocket(wsUrl);
    const deniedCode = await new Promise<number>((r) => denied.on('unexpected-response', (_q, res) => r(res.statusCode ?? 0)));
    expect(deniedCode).toBe(401);

    const ws = new WebSocket(wsUrl, { headers: { Cookie: cookie } });
    const output: string[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout: ${output.join('')}`)), 5000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; data?: string; status?: string };
        if (msg.type === 'status' && msg.status === 'connected') {
          ws.send(JSON.stringify({ type: 'cmd', data: Buffer.from('whoami\r').toString('base64') }));
        }
        if (msg.type === 'cmd' && msg.data) output.push(Buffer.from(msg.data, 'base64').toString());
        if (output.join('').includes('\r\nroot\r\n')) {
          clearTimeout(timer);
          resolve();
        }
      });
      ws.on('error', reject);
    });
    ws.close();
    expect(output.join('')).toContain('sg-edge-02');
  });

  it('records an audit trail', async () => {
    const logs = await api<{ items: { action: string }[] }>('/api/audit-logs?pageSize=100');
    const actions = logs.body.items.map((l) => l.action);
    expect(actions).toContain('container.start');
    expect(actions).toContain('container.upgrade');
    expect(actions).toContain('compose.rebuildPull');
    expect(actions).toContain('app.upgrade');
    expect(actions).toContain('app.storeSync');
    expect(actions).toContain('server.create');
    expect(actions).toContain('auth.login');
    expect(actions).toContain('terminal.open.local');
  });
});
