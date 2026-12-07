/**
 * A small in-memory imitation of a 1Panel V2 node. It verifies real API-key
 * signatures, keeps mutable state for containers/sites/files/cronjobs, streams
 * container logs as base64 SSE frames and offers a toy shell over the terminal
 * WebSocket. Used by integration tests and `npm run dev:mock`.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { signHmacSha256, signMd5 } from '../onepanel/signer';

export interface MockProfile {
  apiKey: string;
  /** 'both' = current 1Panel (md5 or hmac); 'md5' = early V2 release */
  signatures: 'both' | 'md5';
  hostname: string;
  distro: string;
  cpuBase: number;
  memBase: number;
  diskPercent: number;
  cores: number;
  memTotalGb: number;
}

export interface MockHandle {
  server: Server;
  port: number;
  url: string;
  state: MockState;
  close(): Promise<void>;
}

type Json = Record<string, unknown>;

interface MockFile {
  content?: string;
  isDir: boolean;
  mode: string;
  modTime: string;
  size?: number;
}

interface MockState {
  containers: {
    containerID: string;
    name: string;
    imageName: string;
    state: string;
    ports: string[];
    network: string[];
    isFromApp: boolean;
    isFromCompose: boolean;
    appName: string;
    createTime: string;
    runTime: string;
  }[];
  composes: { name: string; path: string; workdir: string; content: string; createdBy: string; createdAt: string }[];
  images: { id: string; tags: string[]; size: number; isUsed: boolean; createdAt: string }[];
  networks: { id: string; name: string; driver: string; subnet: string; gateway: string; createdAt: string }[];
  volumes: { name: string; driver: string; mountpoint: string; createdAt: string }[];
  websites: { id: number; primaryDomain: string; alias: string; type: string; status: string; sitePath: string; sslExpireDate: string; sslStatus: string; protocol: string; nginx: string; createdAt: string; remark: string }[];
  ssl: { id: number; primaryDomain: string; domains: string; provider: string; organization: string; autoRenew: boolean; expireDate: string; startDate: string; status: string; type: string; description: string; createdAt: string }[];
  files: Map<string, MockFile>;
  apps: { id: number; name: string; appName: string; appKey: string; version: string; status: string; httpPort: number; canUpdate: boolean; path: string; createdAt: string; container: string }[];
  cronjobs: { id: number; name: string; type: string; spec: string; script: string; status: string; timeout: number; retainCopies: number; lastRecordStatus: string; lastRecordTime: string }[];
  records: { id: number; cronjobID: number; startTime: string; status: string; message: string; interval: number; log: string }[];
  opLogs: Json[];
  loginLogs: Json[];
  netSent: number;
  netRecv: number;
  bootAt: number;
  restarts: string[];
}

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const DAY = 86_400_000;
const GB = 1024 ** 3;

function seed(profile: MockProfile): MockState {
  const files = new Map<string, MockFile>();
  const dir = (p: string) => files.set(p, { isDir: true, mode: '0755', modTime: iso(-3 * DAY) });
  const file = (p: string, content: string, mode = '0644') => files.set(p, { isDir: false, content, mode, modTime: iso(-DAY) });
  ['/', '/opt', '/opt/1panel', '/opt/1panel/apps', '/opt/1panel/www', '/opt/1panel/www/sites', '/etc', '/etc/nginx', '/root', '/var', '/var/log', '/opt/1panel/docker', '/opt/1panel/docker/compose', '/opt/1panel/docker/compose/monitoring'].forEach(dir);
  file('/etc/hostname', `${profile.hostname}\n`);
  file('/etc/nginx/nginx.conf', 'user  nginx;\nworker_processes  auto;\n\nevents {\n    worker_connections  1024;\n}\n\nhttp {\n    include       /etc/nginx/mime.types;\n    sendfile        on;\n    keepalive_timeout  65;\n    include /etc/nginx/conf.d/*.conf;\n}\n');
  file('/root/.bashrc', 'export PS1="\\u@\\h:\\w\\$ "\nalias ll="ls -alF"\n');
  file('/root/deploy.sh', '#!/usr/bin/env bash\nset -euo pipefail\n\necho "pulling latest images"\ndocker compose pull\ndocker compose up -d\n', '0755');
  file('/var/log/syslog', Array.from({ length: 40 }, (_, i) => `Dec  7 1${i % 10}:0${i % 6}:12 ${profile.hostname} systemd[1]: Started Session ${i + 100} of user root.`).join('\n'));
  file('/var/log/auth.log', `Dec  7 10:02:11 ${profile.hostname} sshd[2211]: Accepted publickey for root from 198.51.100.7 port 51522 ssh2\n`);
  const composeYaml = 'services:\n  prometheus:\n    image: prom/prometheus:v2.54.1\n    restart: unless-stopped\n    ports:\n      - "9090:9090"\n  grafana:\n    image: grafana/grafana:11.2.0\n    restart: unless-stopped\n    ports:\n      - "3001:3000"\n';
  file('/opt/1panel/docker/compose/monitoring/docker-compose.yml', composeYaml);

  const mk = (name: string, image: string, state: string, ports: string[], extra: Partial<MockState['containers'][number]> = {}) => ({
    containerID: Buffer.from(name).toString('hex').padEnd(64, '0').slice(0, 64),
    name,
    imageName: image,
    state,
    ports,
    network: ['1panel-network'],
    isFromApp: false,
    isFromCompose: false,
    appName: '',
    createTime: iso(-12 * DAY),
    runTime: state === 'running' ? '6 days' : '',
    ...extra,
  });

  return {
    containers: [
      mk('1Panel-openresty-a1b2', '1panel/openresty:1.27.1.2-0-1-focal', 'running', ['0.0.0.0:80->80/tcp', '0.0.0.0:443->443/tcp'], { isFromApp: true, appName: 'openresty' }),
      mk('1Panel-mysql-c3d4', 'mysql:8.4.2', 'running', ['127.0.0.1:3306->3306/tcp'], { isFromApp: true, appName: 'mysql' }),
      mk('1Panel-redis-e5f6', 'redis:7.4.0', 'running', ['127.0.0.1:6379->6379/tcp'], { isFromApp: true, appName: 'redis' }),
      mk('monitoring-prometheus-1', 'prom/prometheus:v2.54.1', 'running', ['0.0.0.0:9090->9090/tcp'], { isFromCompose: true }),
      mk('monitoring-grafana-1', 'grafana/grafana:11.2.0', 'running', ['0.0.0.0:3001->3000/tcp'], { isFromCompose: true }),
      mk('uptime-kuma', 'louislam/uptime-kuma:1.23.15', 'exited', ['0.0.0.0:3002->3001/tcp']),
      mk('backup-worker', 'alpine:3.20', 'paused', []),
    ],
    composes: [
      { name: 'monitoring', path: '/opt/1panel/docker/compose/monitoring/docker-compose.yml', workdir: '/opt/1panel/docker/compose/monitoring', content: composeYaml, createdBy: '1Panel', createdAt: iso(-20 * DAY) },
    ],
    images: [
      { id: 'sha256:9f1c0e6d8a', tags: ['mysql:8.4.2'], size: 603 * 1024 * 1024, isUsed: true, createdAt: iso(-40 * DAY) },
      { id: 'sha256:1d2e3f4a5b', tags: ['redis:7.4.0'], size: 117 * 1024 * 1024, isUsed: true, createdAt: iso(-35 * DAY) },
      { id: 'sha256:7a8b9c0d1e', tags: ['1panel/openresty:1.27.1.2-0-1-focal'], size: 312 * 1024 * 1024, isUsed: true, createdAt: iso(-30 * DAY) },
      { id: 'sha256:2b3c4d5e6f', tags: ['prom/prometheus:v2.54.1'], size: 289 * 1024 * 1024, isUsed: true, createdAt: iso(-25 * DAY) },
      { id: 'sha256:3c4d5e6f7a', tags: ['grafana/grafana:11.2.0'], size: 452 * 1024 * 1024, isUsed: true, createdAt: iso(-25 * DAY) },
      { id: 'sha256:4d5e6f7a8b', tags: ['node:18-alpine'], size: 131 * 1024 * 1024, isUsed: false, createdAt: iso(-90 * DAY) },
    ],
    networks: [
      { id: 'n1a2b3c4d5e6', name: '1panel-network', driver: 'bridge', subnet: '172.18.0.0/16', gateway: '172.18.0.1', createdAt: iso(-60 * DAY) },
      { id: 'n2b3c4d5e6f7', name: 'bridge', driver: 'bridge', subnet: '172.17.0.0/16', gateway: '172.17.0.1', createdAt: iso(-90 * DAY) },
      { id: 'n3c4d5e6f7a8', name: 'monitoring_default', driver: 'bridge', subnet: '172.20.0.0/16', gateway: '172.20.0.1', createdAt: iso(-20 * DAY) },
    ],
    volumes: [
      { name: 'grafana-data', driver: 'local', mountpoint: '/var/lib/docker/volumes/grafana-data/_data', createdAt: iso(-20 * DAY) },
      { name: 'prometheus-data', driver: 'local', mountpoint: '/var/lib/docker/volumes/prometheus-data/_data', createdAt: iso(-20 * DAY) },
    ],
    websites: [
      { id: 1, primaryDomain: 'www.example.com', alias: 'example', type: 'static', status: 'Running', sitePath: '/opt/1panel/www/sites/example', sslExpireDate: iso(62 * DAY), sslStatus: 'ready', protocol: 'HTTPS', nginx: 'server {\n    listen 80;\n    listen 443 ssl http2;\n    server_name www.example.com example.com;\n    root /www/sites/example/index;\n    index index.html;\n\n    ssl_certificate /www/sites/example/ssl/fullchain.pem;\n    ssl_certificate_key /www/sites/example/ssl/privkey.pem;\n}\n', createdAt: iso(-100 * DAY), remark: '官网' },
      { id: 2, primaryDomain: 'api.example.com', alias: 'api', type: 'proxy', status: 'Running', sitePath: '/opt/1panel/www/sites/api', sslExpireDate: iso(9 * DAY), sslStatus: 'ready', protocol: 'HTTPS', nginx: 'server {\n    listen 443 ssl http2;\n    server_name api.example.com;\n    location / {\n        proxy_pass http://127.0.0.1:8080;\n        proxy_set_header Host $host;\n    }\n}\n', createdAt: iso(-80 * DAY), remark: '' },
      { id: 3, primaryDomain: 'blog.example.org', alias: 'blog', type: 'runtime', status: 'Stopped', sitePath: '/opt/1panel/www/sites/blog', sslExpireDate: '0001-01-01T00:00:00Z', sslStatus: '', protocol: 'HTTP', nginx: 'server {\n    listen 80;\n    server_name blog.example.org;\n}\n', createdAt: iso(-10 * DAY), remark: '' },
    ],
    ssl: [
      { id: 1, primaryDomain: 'www.example.com', domains: 'example.com', provider: 'dnsAccount', organization: "Let's Encrypt", autoRenew: true, expireDate: iso(62 * DAY), startDate: iso(-28 * DAY), status: 'ready', type: 'autoRenew', description: '', createdAt: iso(-100 * DAY) },
      { id: 2, primaryDomain: 'api.example.com', domains: '', provider: 'http', organization: "Let's Encrypt", autoRenew: false, expireDate: iso(9 * DAY), startDate: iso(-81 * DAY), status: 'ready', type: '', description: '', createdAt: iso(-80 * DAY) },
      { id: 3, primaryDomain: 'legacy.example.net', domains: '', provider: 'manual', organization: 'Sectigo', autoRenew: false, expireDate: iso(-3 * DAY), startDate: iso(-368 * DAY), status: 'ready', type: '', description: '旧证书', createdAt: iso(-370 * DAY) },
    ],
    files,
    apps: [
      { id: 1, name: 'openresty', appName: 'OpenResty', appKey: 'openresty', version: '1.27.1.2-0-1-focal', status: 'Running', httpPort: 80, canUpdate: false, path: '/opt/1panel/apps/openresty/openresty', createdAt: iso(-100 * DAY), container: '1Panel-openresty-a1b2' },
      { id: 2, name: 'mysql', appName: 'MySQL', appKey: 'mysql', version: '8.4.2', status: 'Running', httpPort: 3306, canUpdate: true, path: '/opt/1panel/apps/mysql/mysql', createdAt: iso(-90 * DAY), container: '1Panel-mysql-c3d4' },
      { id: 3, name: 'redis', appName: 'Redis', appKey: 'redis', version: '7.4.0', status: 'Running', httpPort: 6379, canUpdate: false, path: '/opt/1panel/apps/redis/redis', createdAt: iso(-90 * DAY), container: '1Panel-redis-e5f6' },
      { id: 4, name: 'uptime-kuma', appName: 'Uptime Kuma', appKey: 'uptime-kuma', version: '1.23.15', status: 'Stopped', httpPort: 3002, canUpdate: false, path: '/opt/1panel/apps/uptime-kuma/uptime-kuma', createdAt: iso(-30 * DAY), container: 'uptime-kuma' },
    ],
    cronjobs: [
      { id: 1, name: '每日数据库备份', type: 'database', spec: '0 3 * * *', script: '', status: 'Enable', timeout: 3600, retainCopies: 7, lastRecordStatus: 'Success', lastRecordTime: iso(-8 * 3600_000) },
      { id: 2, name: '清理 Docker 缓存', type: 'shell', spec: '30 4 * * 0', script: 'docker system prune -af --filter "until=168h"', status: 'Enable', timeout: 1800, retainCopies: 4, lastRecordStatus: 'Failed', lastRecordTime: iso(-2 * DAY) },
      { id: 3, name: '同步站点到对象存储', type: 'shell', spec: '0 */6 * * *', script: 'rclone sync /opt/1panel/www/sites remote:sites', status: 'Disable', timeout: 3600, retainCopies: 7, lastRecordStatus: '', lastRecordTime: '' },
    ],
    records: [
      { id: 1, cronjobID: 1, startTime: iso(-8 * 3600_000), status: 'Success', message: '', interval: 4213, log: '[03:00:00] dumping database app_prod\n[03:00:04] uploaded app_prod_20261207.sql.gz (18.2 MB)\n[03:00:04] done' },
      { id: 2, cronjobID: 2, startTime: iso(-2 * DAY), status: 'Failed', message: 'exit status 1', interval: 1302, log: 'Error response from daemon: a prune operation is already running\n' },
      { id: 3, cronjobID: 2, startTime: iso(-9 * DAY), status: 'Success', message: '', interval: 9821, log: 'Total reclaimed space: 2.31GB\n' },
    ],
    opLogs: Array.from({ length: 23 }, (_, i) => ({
      id: 23 - i,
      source: ['containers', 'websites', 'files', 'cronjobs'][i % 4],
      user: 'admin',
      ip: '198.51.100.7',
      path: '/api/v2/containers/operate',
      method: 'POST',
      status: i % 7 === 3 ? 'Failed' : 'Success',
      message: i % 7 === 3 ? 'container not found' : '',
      detailZH: ['重启容器 [monitoring-grafana-1]', '停止网站 [blog.example.org]', '保存文件 [/root/deploy.sh]', '执行计划任务 [每日数据库备份]'][i % 4],
      detailEN: '',
      createdAt: iso(-i * 3_600_000),
    })),
    loginLogs: Array.from({ length: 8 }, (_, i) => ({
      id: 8 - i,
      ip: i % 3 === 2 ? '203.0.113.99' : '198.51.100.7',
      address: i % 3 === 2 ? '未知' : '上海',
      agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36',
      status: i % 3 === 2 ? 'Failed' : 'Success',
      message: i % 3 === 2 ? '密码错误' : '',
      createdAt: iso(-i * 9 * 3_600_000),
    })),
    netSent: 8 * GB,
    netRecv: 21 * GB,
    bootAt: Date.now() - (6 * DAY + 5 * 3600_000),
    restarts: [],
  };
}

function wave(base: number, amp: number, periodMs: number): number {
  const v = base + amp * Math.sin(Date.now() / periodMs) + (Math.random() - 0.5) * amp * 0.6;
  return Math.max(0.5, Math.min(99.5, v));
}

function fileInfo(path: string, f: MockFile, withContent = false): Json {
  const name = path === '/' ? '/' : path.split('/').pop()!;
  const ext = name.includes('.') ? `.${name.split('.').pop()}` : '';
  return {
    path,
    name,
    user: 'root',
    group: 'root',
    extension: ext,
    content: withContent ? (f.content ?? '') : '',
    size: f.isDir ? 4096 : (f.size ?? Buffer.byteLength(f.content ?? '')),
    isDir: f.isDir,
    isSymlink: false,
    isHidden: name.startsWith('.'),
    linkPath: '',
    type: f.isDir ? 'dir' : 'file',
    mode: f.mode,
    mimeType: f.isDir ? '' : 'text/plain',
    modTime: f.modTime,
    updateTime: f.modTime,
    items: null,
    itemTotal: 0,
  };
}

function children(state: MockState, dir: string): string[] {
  const prefix = dir === '/' ? '/' : `${dir}/`;
  return [...state.files.keys()].filter((p) => p !== dir && p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).sort();
}

function paginate<T>(items: T[], body: Json): { items: T[]; total: number } {
  const page = Number(body.page ?? 1) || 1;
  const pageSize = Number(body.pageSize ?? 20) || 20;
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length };
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export function verifySignature(profile: MockProfile, headers: IncomingMessage['headers']): boolean {
  const token = String(headers['1panel-token'] ?? '').toLowerCase();
  const ts = String(headers['1panel-timestamp'] ?? '');
  if (!token || !/^\d+$/.test(ts)) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  if (token === signMd5(profile.apiKey, ts)) return true;
  return profile.signatures === 'both' && token === signHmacSha256(profile.apiKey, ts);
}

export function startMockPanel(profile: MockProfile, port = 0): Promise<MockHandle> {
  const state = seed(profile);

  const ok = (res: ServerResponse, data: unknown = null) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 200, message: '', data }));
  };
  const fail = (res: ServerResponse, status: number, message: string) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: status, message, data: null }));
  };

  const current = (ioOption = 'all', netOption = 'all') => {
    state.netSent += Math.floor(200_000 + Math.random() * 600_000);
    state.netRecv += Math.floor(500_000 + Math.random() * 1_500_000);
    const hasIo = ioOption === 'all' || ioOption === 'vda';
    const hasNet = netOption === 'all' || netOption === 'eth0';
    const memTotal = profile.memTotalGb * GB;
    const memPercent = wave(profile.memBase, 4, 40_000);
    const cpu = wave(profile.cpuBase, profile.cpuBase * 0.35, 23_000);
    const diskTotal = 200 * GB;
    return {
      uptime: Math.floor((Date.now() - state.bootAt) / 1000),
      timeSinceUptime: new Date(state.bootAt).toISOString(),
      procs: 212,
      load1: +(cpu / 100 * profile.cores).toFixed(2),
      load5: +(profile.cpuBase / 100 * profile.cores).toFixed(2),
      load15: +(profile.cpuBase / 110 * profile.cores).toFixed(2),
      loadUsagePercent: cpu,
      cpuPercent: Array.from({ length: profile.cores }, () => wave(profile.cpuBase, 15, 9_000)),
      cpuUsedPercent: cpu,
      cpuUsed: (cpu / 100) * profile.cores,
      cpuTotal: profile.cores,
      memoryTotal: memTotal,
      memoryUsed: Math.floor((memTotal * memPercent) / 100),
      memoryFree: Math.floor(memTotal * 0.08),
      memoryCache: Math.floor(memTotal * 0.2),
      memoryAvailable: Math.floor((memTotal * (100 - memPercent)) / 100),
      memoryUsedPercent: memPercent,
      swapMemoryTotal: 2 * GB,
      swapMemoryUsed: 0.3 * GB,
      swapMemoryUsedPercent: 15,
      ioReadBytes: hasIo ? 120 * GB : 0,
      ioWriteBytes: hasIo ? 340 * GB : 0,
      diskData: [
        { path: '/', type: 'ext4', device: '/dev/vda1', total: diskTotal, used: Math.floor((diskTotal * profile.diskPercent) / 100), free: Math.floor((diskTotal * (100 - profile.diskPercent)) / 100), usedPercent: profile.diskPercent, inodesUsedPercent: 12 },
        { path: '/data', type: 'xfs', device: '/dev/vdb1', total: 500 * GB, used: 180 * GB, free: 320 * GB, usedPercent: 36, inodesUsedPercent: 3 },
      ],
      netBytesSent: hasNet ? state.netSent : 0,
      netBytesRecv: hasNet ? state.netRecv : 0,
      shotTime: iso(),
    };
  };
  const base = (ioOption = 'all', netOption = 'all') => ({
    websiteNumber: state.websites.length,
    databaseNumber: 2,
    cronjobNumber: state.cronjobs.length,
    appInstalledNumber: state.apps.length,
    hostname: profile.hostname,
    os: 'linux',
    platform: profile.distro.split(' ')[0]!.toLowerCase(),
    platformFamily: 'debian',
    platformVersion: profile.distro.split(' ')[1] ?? '',
    prettyDistro: profile.distro,
    kernelArch: 'x86_64',
    kernelVersion: '6.8.0-45-generic',
    virtualizationSystem: 'kvm',
    ipV4Addr: '203.0.113.10',
    cpuCores: profile.cores,
    cpuLogicalCores: profile.cores * 2,
    cpuModelName: 'AMD EPYC 7763 64-Core Processor',
    currentInfo: current(ioOption, netOption),
  });
  const procs = (by: 'cpu' | 'mem') =>
    [
      ['mysqld', 'mysql', 1203],
      ['dockerd', 'root', 811],
      ['1panel-core', 'root', 642],
      ['grafana', '472', 2311],
      ['prometheus', 'nobody', 2290],
      ['redis-server', '999', 1350],
      ['openresty', 'root', 990],
    ].map(([name, user, pid], i) => ({
      name,
      user,
      pid,
      cmd: `/usr/bin/${name}`,
      percent: +(by === 'cpu' ? wave(18 - i * 2.4, 3, 7000) : wave(14 - i * 1.7, 1, 30000)).toFixed(1),
      memory: (900 - i * 110) * 1024 * 1024,
    }));

  type Handler = (body: Json, req: IncomingMessage, res: ServerResponse, url: URL, raw: Buffer) => unknown | Promise<unknown>;
  const routes: Record<string, Handler> = {
    'GET /dashboard/current/top/cpu': () => procs('cpu'),
    'GET /dashboard/current/top/mem': () => procs('mem'),
    'POST /dashboard/system/restart/1panel': () => void state.restarts.push('1panel'),
    'POST /dashboard/system/restart/system': () => void state.restarts.push('system'),

    'POST /containers/search': (b) => {
      let list = state.containers;
      if (b.name) list = list.filter((c) => c.name.includes(String(b.name)));
      if (b.state && b.state !== 'all') list = list.filter((c) => c.state === b.state);
      return paginate(list.map((c) => ({ ...c, imageID: '', appInstallName: c.appName, websites: [], isPinned: false, description: '' })), b);
    },
    'GET /containers/list/stats': () =>
      state.containers.filter((c) => c.state === 'running').map((c, i) => ({
        containerID: c.containerID,
        containerName: c.name,
        cpuPercent: +wave(6 + i * 3, 4, 8000).toFixed(2),
        memoryUsage: (120 + i * 90) * 1024 * 1024,
        memoryLimit: profile.memTotalGb * GB,
        memoryPercent: +(((120 + i * 90) * 1024 * 1024) / (profile.memTotalGb * GB) * 100).toFixed(2),
      })),
    'POST /containers/operate': (b, _q, res) => {
      const names = (b.names as string[]) ?? [];
      const op = String(b.operation);
      for (const n of names) {
        const ct = state.containers.find((c) => c.name === n);
        if (!ct) return fail(res, 500, `container ${n} not found`);
        if (op === 'remove') state.containers = state.containers.filter((c) => c.name !== n);
        else ct.state = op === 'stop' || op === 'kill' ? 'exited' : op === 'pause' ? 'paused' : 'running';
      }
      return null;
    },
    'POST /containers/upgrade': (b, _q, res) => {
      const names = (b.names as string[]) ?? [];
      const image = String(b.image ?? '').trim();
      if (!names.length || !image) return fail(res, 400, 'names and image are required');
      for (const n of names) {
        const ct = state.containers.find((c) => c.name === n);
        if (!ct) return fail(res, 500, `container ${n} not found`);
        ct.imageName = image;
        ct.state = 'running';
        ct.runTime = '1 minute';
      }
      if (!state.images.some((i) => i.tags.includes(image))) {
        state.images.unshift({ id: `sha256:${Math.random().toString(16).slice(2, 12)}`, tags: [image], size: 96 * 1024 * 1024, isUsed: true, createdAt: iso() });
      }
      return null;
    },
    'POST /containers/inspect': (b) => {
      const ct = state.containers.find((c) => c.containerID === b.id || c.name === b.id);
      return JSON.stringify({ Id: ct?.containerID, Name: `/${ct?.name}`, State: { Status: ct?.state }, Config: { Image: ct?.imageName, Env: ['TZ=Asia/Shanghai'] } }, null, 2);
    },
    'POST /containers/compose/search': (b) =>
      paginate(
        state.composes.map((cp) => {
          const cts = state.containers.filter((c) => c.name.startsWith(`${cp.name}-`));
          return {
            name: cp.name,
            createdAt: cp.createdAt,
            createdBy: cp.createdBy,
            containerCount: cts.length,
            runningCount: cts.filter((c) => c.state === 'running').length,
            configFile: 'docker-compose.yml',
            workdir: cp.workdir,
            composeFileExists: true,
            isPinned: false,
            path: cp.path,
            containers: cts.map((c) => ({ containerID: c.containerID, name: c.name, createTime: c.createTime, state: c.state, ports: c.ports })),
            env: '',
          };
        }),
        b,
      ),
    'POST /containers/compose/operate': (b) => {
      const cts = state.containers.filter((c) => c.name.startsWith(`${b.name}-`));
      const op = String(b.operation);
      if (op === 'delete') {
        state.composes = state.composes.filter((c) => c.name !== b.name);
        state.containers = state.containers.filter((c) => !c.name.startsWith(`${b.name}-`));
      } else cts.forEach((c) => (c.state = op === 'stop' || op === 'down' ? 'exited' : 'running'));
      return null;
    },
    'POST /containers/compose/update': (b) => {
      const cp = state.composes.find((c) => c.name === b.name);
      if (cp) cp.content = String(b.content);
      state.files.set(String(b.path), { isDir: false, content: String(b.content), mode: '0644', modTime: iso() });
      return null;
    },
    'POST /containers/image/search': (b) => paginate(state.images.filter((i) => !b.info || i.tags.join(',').includes(String(b.info))), b),
    'POST /containers/image/pull': (b) => {
      for (const name of (b.imageName as string[]) ?? []) state.images.unshift({ id: `sha256:${Math.random().toString(16).slice(2, 12)}`, tags: [name], size: 80 * 1024 * 1024, isUsed: false, createdAt: iso() });
      return null;
    },
    'POST /containers/image/remove': (b) => {
      const names = (b.names as string[]) ?? [];
      state.images = state.images.filter((i) => !names.includes(i.id) && !i.tags.some((t) => names.includes(t)));
      return null;
    },
    'POST /containers/network/search': (b) => paginate(state.networks.map((n) => ({ ...n, ipamDriver: 'default', labels: [], attachable: false })), b),
    'POST /containers/network/del': (b) => void (state.networks = state.networks.filter((n) => !(b.names as string[]).includes(n.name))),
    'POST /containers/volume/search': (b) => paginate(state.volumes.map((v) => ({ ...v, labels: [], options: [] })), b),
    'POST /containers/volume/del': (b) => void (state.volumes = state.volumes.filter((v) => !(b.names as string[]).includes(v.name))),

    'POST /websites/search': (b) =>
      paginate(
        state.websites
          .filter((w) => !b.name || w.primaryDomain.includes(String(b.name)))
          .map(({ nginx: _n, ...w }) => ({ ...w, expireDate: '9999-12-31T00:00:00Z', appName: '', runtimeName: w.type === 'runtime' ? 'php-8.3' : '', runtimeType: '', favorite: false, sortOrder: 0, IPV6: false, childSites: [], parentSite: '', sslDomainMismatch: false })),
        b,
      ),
    'POST /websites/operate': (b) => {
      const w = state.websites.find((x) => x.id === b.id);
      if (w) w.status = b.operate === 'stop' ? 'Stopped' : 'Running';
      return null;
    },
    'POST /websites/del': (b) => void (state.websites = state.websites.filter((w) => w.id !== b.id)),
    'POST /websites/nginx/update': (b) => {
      const w = state.websites.find((x) => x.id === b.id);
      if (w) w.nginx = String(b.content);
      return null;
    },
    'POST /websites/log/search': (b) => {
      const w = state.websites.find((x) => x.id === b.id);
      const lines =
        b.logType === 'error.log'
          ? [`2026/12/07 09:12:44 [error] 31#31: *18 open() "/www/sites/${w?.alias}/index/favicon.ico" failed (2: No such file or directory)`]
          : Array.from({ length: 30 }, (_, i) => `198.51.100.${i % 20} - - [07/Dec/2026:10:${String(i).padStart(2, '0')}:00 +0800] "GET /${['', 'api/v1/items', 'assets/app.js', 'login'][i % 4]} HTTP/2.0" ${i % 9 === 4 ? 404 : 200} ${1200 + i * 37} "-" "Mozilla/5.0"`);
      return { enable: true, content: lines.join('\n'), end: true, path: `/opt/1panel/www/sites/${w?.alias}/log/${b.logType}` };
    },
    'POST /websites/ssl/search': (b) => paginate([...state.ssl].sort((a, z) => a.expireDate.localeCompare(z.expireDate)), b),
    'POST /websites/ssl/obtain': (b) => {
      const s = state.ssl.find((x) => x.id === b.ID);
      if (s) {
        s.expireDate = iso(90 * DAY);
        s.startDate = iso();
      }
      return null;
    },
    'POST /websites/ssl/upload': (b) => {
      state.ssl.push({ id: state.ssl.length + 10, primaryDomain: 'uploaded.example.com', domains: '', provider: 'manual', organization: 'Custom CA', autoRenew: false, expireDate: iso(365 * DAY), startDate: iso(), status: 'ready', type: '', description: String(b.description ?? ''), createdAt: iso() });
      return null;
    },
    'POST /websites/ssl/del': (b) => void (state.ssl = state.ssl.filter((s) => !(b.ids as number[]).includes(s.id))),

    'POST /files/search': (b, _r, res) => {
      const path = String(b.path || '/');
      const f = state.files.get(path);
      if (!f || !f.isDir) return fail(res, 500, `${path}: no such directory`);
      let items = children(state, path).map((p) => fileInfo(p, state.files.get(p)!));
      if (!b.showHidden) items = items.filter((i) => !i.isHidden);
      if (b.search) items = items.filter((i) => String(i.name).includes(String(b.search)));
      items.sort((a, z) => Number(z.isDir) - Number(a.isDir) || String(a.name).localeCompare(String(z.name)));
      return { ...fileInfo(path, f), items, itemTotal: items.length };
    },
    'POST /files/content': (b, _r, res) => {
      const f = state.files.get(String(b.path));
      if (!f || f.isDir) return fail(res, 500, 'file not found');
      return fileInfo(String(b.path), f, true);
    },
    'POST /files/save': (b) => {
      const f = state.files.get(String(b.path));
      state.files.set(String(b.path), { isDir: false, mode: f?.mode ?? '0644', content: String(b.content), modTime: iso() });
      return null;
    },
    'POST /files': (b, _r, res) => {
      const p = String(b.path);
      if (state.files.has(p)) return fail(res, 500, 'file already exists');
      state.files.set(p, { isDir: !!b.isDir, content: b.isDir ? undefined : String(b.content ?? ''), mode: b.isDir ? '0755' : '0644', modTime: iso() });
      return null;
    },
    'POST /files/rename': (b) => {
      const from = String(b.oldName);
      const to = String(b.newName);
      for (const [p, f] of [...state.files]) {
        if (p === from || p.startsWith(`${from}/`)) {
          state.files.delete(p);
          state.files.set(to + p.slice(from.length), f);
        }
      }
      return null;
    },
    'POST /files/del': (b) => {
      const p = String(b.path);
      for (const k of [...state.files.keys()]) if (k === p || k.startsWith(`${p}/`)) state.files.delete(k);
      return null;
    },
    'POST /files/mode': (b) => {
      const f = state.files.get(String(b.path));
      if (f) f.mode = `0${Number(b.mode).toString(8)}`;
      return null;
    },
    'POST /files/compress': (b) => {
      state.files.set(`${b.dst}/${b.name}`, { isDir: false, content: '', size: 1024 * 64, mode: '0644', modTime: iso() });
      return null;
    },
    'POST /files/decompress': () => null,
    'GET /files/download': (_b, _r, res, url) => {
      const p = url.searchParams.get('path') ?? '';
      const f = state.files.get(p);
      if (!f || f.isDir) return fail(res, 500, 'file not found');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=utf-8''${encodeURIComponent(p.split('/').pop()!)}` });
      res.end(f.content ?? '');
      return undefined;
    },
    'POST /files/upload': async (_b, req, res, url, raw) => {
      const request = new Request(url, { method: 'POST', headers: req.headers as Record<string, string>, body: raw });
      const form = await request.formData();
      const dir = String(form.get('path'));
      for (const item of form.getAll('file')) {
        if (typeof item === 'string') continue;
        state.files.set(`${dir === '/' ? '' : dir}/${item.name}`, { isDir: false, content: await item.text(), mode: '0644', modTime: iso() });
      }
      return ok(res);
    },

    'POST /apps/installed/search': (b) =>
      paginate(
        state.apps
          .filter((a) => (!b.name || a.name.includes(String(b.name))) && (!b.update || a.canUpdate))
          .map((a) => ({ ...a, appID: a.id, message: '', httpsPort: 0, icon: '', appType: 'runtime', appStatus: '', webUI: '', serviceName: a.name })),
        b,
      ),
    'POST /apps/installed/update/versions': (b, _q, res) => {
      const id = Number(b.appInstallID);
      const a = state.apps.find((x) => x.id === id);
      if (!a) return fail(res, 500, `app install ${id} not found`);
      if (!a.canUpdate) return [];
      const candidates = [
        { detailId: a.id * 1000 + 2, version: a.appKey === 'mysql' ? '8.4.4' : `${a.version}-next2` },
        { detailId: a.id * 1000 + 1, version: a.appKey === 'mysql' ? '8.4.3' : `${a.version}-next1` },
      ];
      const targetVer = String(b.updateVersion || candidates[0]!.version);
      return candidates.map((c) => ({
        detailId: c.detailId,
        version: c.version,
        dockerCompose:
          c.version === targetVer
            ? `services:\n  ${a.name}:\n    image: ${a.appKey}:${c.version}\n    restart: always\n`
            : '',
      }));
    },
    'POST /apps/installed/op': (b, _q, res) => {
      const a = state.apps.find((x) => x.id === b.installId);
      if (!a) return null;
      if (b.operate === 'delete') state.apps = state.apps.filter((x) => x.id !== a.id);
      else if (b.operate === 'upgrade') {
        const detailId = Number(b.detailId);
        if (!detailId) return fail(res, 400, 'detailId is required');
        a.version =
          detailId === a.id * 1000 + 1
            ? a.appKey === 'mysql'
              ? '8.4.3'
              : `${a.version}-next1`
            : a.appKey === 'mysql'
              ? '8.4.4'
              : `${a.version}-next2`;
        a.canUpdate = false;
        a.status = 'Running';
      } else if (b.operate !== 'sync') a.status = b.operate === 'stop' ? 'Stopped' : 'Running';
      return null;
    },
    'POST /apps/sync/remote': () => null,
    'POST /apps/search': (b) => {
      const catalog = [
        ['MySQL', 'mysql', '开源关系型数据库', ['Database']],
        ['Redis', 'redis', '高性能键值存储', ['Database']],
        ['OpenResty', 'openresty', '基于 Nginx 的 Web 平台', ['Server']],
        ['Uptime Kuma', 'uptime-kuma', '自托管的可用性监控工具', ['Tool']],
        ['Gitea', 'gitea', '轻量级自托管 Git 服务', ['DevOps']],
        ['Halo', 'halo', '强大易用的开源建站工具', ['Website']],
        ['MinIO', 'minio', '兼容 S3 的对象存储', ['Storage']],
        ['Ollama', 'ollama', '本地运行大语言模型', ['AI']],
        ['Nextcloud', 'nextcloud', '私有云盘与协作套件', ['Storage']],
        ['PostgreSQL', 'postgresql', '先进的开源关系型数据库', ['Database']],
      ] as const;
      let list = catalog.map(([name, key, description, tags], i) => ({
        id: i + 1,
        name,
        key,
        description,
        status: 'Active',
        installed: state.apps.some((a) => a.appKey === key),
        limit: key === 'openresty' ? 1 : 0,
        tags,
        recommend: 10 - i,
        type: 'runtime',
      }));
      if (b.name) list = list.filter((a) => a.name.toLowerCase().includes(String(b.name).toLowerCase()));
      const tags = (b.tags as string[]) ?? [];
      if (tags.length) list = list.filter((a) => a.tags.some((t) => tags.includes(t)));
      return paginate(list, b);
    },
    'GET /apps/tags': () => ['Database', 'Server', 'Tool', 'DevOps', 'Website', 'Storage', 'AI'].map((k) => ({ key: k, name: { Database: '数据库', Server: 'Web 服务器', Tool: '实用工具', DevOps: 'DevOps', Website: '建站', Storage: '存储', AI: 'AI' }[k] })),

    'POST /core/logs/operation': (b) => paginate(state.opLogs.filter((l) => !b.operation || String(l.detailZH).includes(String(b.operation))), b),
    'POST /core/logs/login': (b) => paginate(state.loginLogs.filter((l) => !b.info || String(l.ip).includes(String(b.info))), b),
    'POST /core/logs/clean': (b) => {
      if (b.logType === 'operation') state.opLogs = [];
      else state.loginLogs = [];
      return null;
    },
    'GET /logs/system/files': () => ['syslog', 'auth.log'],
    'POST /logs/system/read': (b) => ({ content: state.files.get(`/var/log/${b.name}`)?.content ?? '', end: true }),

    'POST /cronjobs/search': (b) =>
      paginate(
        state.cronjobs
          .filter((j) => !b.info || j.name.includes(String(b.info)))
          .map((j) => ({ ...j, groupID: 0, specCustom: true, executor: 'bash', scriptMode: 'input', command: '', containerName: '', user: 'root', retryTimes: 0 })),
        b,
      ),
    'POST /cronjobs/load/info': (b) => state.cronjobs.find((j) => j.id === b.id) ?? null,
    'POST /cronjobs/status': (b) => {
      const j = state.cronjobs.find((x) => x.id === b.id);
      if (j) j.status = String(b.status);
      return null;
    },
    'POST /cronjobs/handle': (b) => {
      const j = state.cronjobs.find((x) => x.id === b.id);
      if (!j) return null;
      j.lastRecordStatus = 'Success';
      j.lastRecordTime = iso();
      state.records.unshift({ id: state.records.length + 100, cronjobID: j.id, startTime: iso(), status: 'Success', message: '', interval: 812, log: `$ ${j.script || j.name}\nfinished in 0.8s\n` });
      return null;
    },
    'POST /cronjobs/del': (b) => void (state.cronjobs = state.cronjobs.filter((j) => !(b.ids as number[]).includes(j.id))),
    'POST /cronjobs': (b) => {
      const id = Math.max(0, ...state.cronjobs.map((j) => j.id)) + 1;
      state.cronjobs.push({ id, name: String(b.name), type: String(b.type), spec: String(b.spec), script: String(b.script ?? ''), status: 'Enable', timeout: Number(b.timeout), retainCopies: Number(b.retainCopies), lastRecordStatus: '', lastRecordTime: '' });
      return null;
    },
    'POST /cronjobs/update': (b) => {
      const j = state.cronjobs.find((x) => x.id === b.id);
      if (j) Object.assign(j, { name: b.name, spec: b.spec, script: b.script, timeout: b.timeout, retainCopies: b.retainCopies });
      return null;
    },
    'POST /cronjobs/search/records': (b) => paginate(state.records.filter((r) => r.cronjobID === b.cronjobID).map(({ log: _l, ...r }) => ({ ...r, taskID: '', records: '', file: '' })), b),
    'POST /cronjobs/records/log': (b) => state.records.find((r) => r.id === b.id)?.log ?? '',

    'POST /hosts/search': (b) =>
      paginate(
        [
          { id: 1, name: 'db-replica', addr: '10.0.0.12', port: 22, user: 'root', groupBelong: 'default', description: '' },
          { id: 2, name: 'edge-sg', addr: '192.0.2.44', port: 2222, user: 'ops', groupBelong: 'default', description: '' },
        ],
        b,
      ),
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    if (!url.pathname.startsWith('/api/v2')) return fail(res, 404, 'not found');
    if (!verifySignature(profile, req.headers)) return fail(res, 401, 'API 接口密钥错误');
    const path = url.pathname.slice('/api/v2'.length);

    // SSE container logs
    if (req.method === 'GET' && path === '/containers/search/log') {
      if (!String(req.headers.accept).includes('text/event-stream')) return ok(res, null);
      const name = url.searchParams.get('container') ?? '';
      const ct = state.containers.find((c) => c.name === name || c.containerID === name);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      if (!ct) {
        res.end('event: container-missing\ndata: {}\n\n');
        return;
      }
      const send = (line: string) => res.write(`data: ${Buffer.from(`${line}\n`).toString('base64')}\n\n`);
      const tail = Math.min(Number(url.searchParams.get('tail') ?? 50) || 50, 200);
      for (let i = tail; i > 0; i -= 1) send(`${new Date(Date.now() - i * 5000).toISOString()} [info] ${ct.name}: handled request #${1000 - i} in ${(Math.random() * 40).toFixed(1)}ms`);
      if (url.searchParams.get('follow') !== 'true') {
        res.end('event: complete\ndata: {}\n\n');
        return;
      }
      let n = 0;
      const timer = setInterval(() => {
        n += 1;
        send(`${iso()} [${n % 11 === 0 ? 'warn' : 'info'}] ${ct.name}: ${n % 11 === 0 ? 'slow upstream response 1.2s' : `GET /healthz 200 ${(Math.random() * 5).toFixed(2)}ms`}`);
      }, 1000);
      req.on('close', () => clearInterval(timer));
      return;
    }

    // dynamic routes
    let key = `${req.method} ${path}`;
    const dashMatch = /^\/dashboard\/(base|current)\/([^/]+)\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && dashMatch) {
      const [, kind, ioOption, netOption] = dashMatch;
      return ok(res, kind === 'base' ? base(ioOption, netOption) : current(ioOption, netOption));
    }
    const nginxMatch = /^\/websites\/(\d+)\/config\/openresty$/.exec(path);
    if (req.method === 'GET' && nginxMatch) {
      const w = state.websites.find((x) => x.id === Number(nginxMatch[1]));
      return w ? ok(res, { path: `/opt/1panel/apps/openresty/openresty/conf/conf.d/${w.primaryDomain}.conf`, content: w.nginx }) : fail(res, 500, 'website not found');
    }
    const handler = routes[key];
    if (!handler) {
      key = '';
      return fail(res, 404, `mock: no route for ${req.method} ${path}`);
    }
    const raw = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req);
    let body: Json = {};
    if (raw.length && String(req.headers['content-type']).includes('application/json')) {
      try {
        body = JSON.parse(raw.toString('utf8')) as Json;
      } catch {
        return fail(res, 400, 'bad json');
      }
    }
    try {
      const result = await handler(body, req, res, url, raw);
      if (!res.headersSent) ok(res, result ?? null);
    } catch (err) {
      if (!res.headersSent) fail(res, 500, err instanceof Error ? err.message : String(err));
    }
  });

  // toy terminal over the 1Panel frame protocol
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const kind = /^\/api\/v2\/hosts\/terminal\/(local|container|ssh)$/.exec(url.pathname)?.[1];
    if (!kind || !verifySignature(profile, req.headers) || req.headers.origin) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const host = kind === 'container' ? (url.searchParams.get('containerid') ?? 'container').slice(0, 12) : kind === 'ssh' ? `host-${url.searchParams.get('id')}` : profile.hostname;
      const prompt = `\x1b[32mroot@${host}\x1b[0m:\x1b[34m~\x1b[0m# `;
      const out = (text: string) => ws.send(JSON.stringify({ type: 'cmd', data: Buffer.from(text).toString('base64') }));
      let line = '';
      out(`Welcome to ${profile.distro} (mock 1Panel terminal, ${kind})\r\n\r\n${prompt}`);
      ws.on('message', (raw) => {
        let msg: { type?: string; data?: string; timestamp?: string };
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.type === 'heartbeat') return ws.send(JSON.stringify({ type: 'heartbeat', timestamp: msg.timestamp }));
        if (msg.type !== 'cmd' || !msg.data) return;
        const input = Buffer.from(msg.data, 'base64').toString('utf8');
        for (const ch of input) {
          if (ch === '\r' || ch === '\n') {
            const cmd = line.trim();
            line = '';
            const reply: Record<string, string> = {
              '': '',
              whoami: 'root',
              hostname: host,
              pwd: '/root',
              date: new Date().toString(),
              'uname -a': `Linux ${host} 6.8.0-45-generic #45-Ubuntu SMP x86_64 GNU/Linux`,
              ls: 'deploy.sh',
              uptime: ` ${new Date().toTimeString().slice(0, 8)} up 6 days,  5:02,  1 user,  load average: 0.42, 0.37, 0.31`,
              'docker ps': state.containers.filter((c) => c.state === 'running').map((c) => `${c.containerID.slice(0, 12)}   ${c.imageName.padEnd(40)} ${c.name}`).join('\r\n'),
              help: 'mock commands: whoami hostname pwd date uname -a ls uptime "docker ps" exit',
            };
            if (cmd === 'exit') {
              out('\r\nlogout\r\n');
              ws.close();
              return;
            }
            out(`\r\n${cmd in reply ? reply[cmd] : `bash: ${cmd.split(' ')[0]}: command not found`}${reply[cmd] === '' ? '' : '\r\n'}${prompt}`);
          } else if (ch === '\x7f') {
            if (line.length) {
              line = line.slice(0, -1);
              out('\b \b');
            }
          } else if (ch === '\x03') {
            line = '';
            out(`^C\r\n${prompt}`);
          } else if (ch >= ' ') {
            line += ch;
            out(ch);
          }
        }
      });
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const actual = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        port: actual,
        url: `http://127.0.0.1:${actual}`,
        state,
        close: () =>
          new Promise<void>((r) => {
            wss.clients.forEach((c) => c.terminate());
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}

export const DEFAULT_PROFILES: MockProfile[] = [
  { apiKey: 'mock-key-hk-prod-01', signatures: 'both', hostname: 'hk-prod-01', distro: 'Ubuntu 24.04', cpuBase: 22, memBase: 58, diskPercent: 47, cores: 4, memTotalGb: 8 },
  // memBase 96 keeps memory above the 90% "degraded" threshold despite jitter
  { apiKey: 'mock-key-sg-edge-02', signatures: 'md5', hostname: 'sg-edge-02', distro: 'Debian 12', cpuBase: 62, memBase: 96, diskPercent: 72, cores: 2, memTotalGb: 4 },
  { apiKey: 'mock-key-sh-lab-03', signatures: 'both', hostname: 'sh-lab-03', distro: 'Rocky 9.4', cpuBase: 8, memBase: 31, diskPercent: 18, cores: 8, memTotalGb: 32 },
];
