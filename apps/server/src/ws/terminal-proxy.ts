import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { ResolvedAuthMode } from '@ai1panel/shared';
import type { Deps } from '../app-context';
import { SESSION_COOKIE } from '../lib/http';
import { buildAuthHeaders } from '../onepanel/signer';

const PATH_RE = /^\/api\/nodes\/(\d+)\/ws\/terminal$/;
const KINDS = new Set(['local', 'container', 'ssh']);

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients
  try {
    const o = new URL(origin);
    const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host;
    return !!host && o.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function reject(socket: Duplex, status: number, message: string): void {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

function frame(type: 'error' | 'status' | 'close', message: string): string {
  return JSON.stringify(type === 'status' ? { type, status: message } : { type, message });
}

/**
 * Bridges browser WebSockets to 1Panel's /api/v2/hosts/terminal/{local|container|ssh}.
 * The browser cannot send 1Panel auth headers and 1Panel rejects foreign
 * Origins, so the console terminates the socket, signs a fresh upstream
 * handshake (no Origin header) and pipes frames verbatim in both directions.
 */
export function createTerminalUpgradeHandler(deps: Deps) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  return async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const match = PATH_RE.exec(url.pathname);
    if (!match) return false;

    try {
      if (!sameOrigin(req)) return reject(socket, 403, 'Forbidden'), true;
      const session = await deps.auth.resolveSession(readCookie(req.headers.cookie, SESSION_COOKIE));
      if (!session) return reject(socket, 401, 'Unauthorized'), true;
      const kind = url.searchParams.get('kind') ?? 'local';
      if (!KINDS.has(kind)) return reject(socket, 400, 'Bad Request'), true;
      const row = await deps.registry.getRow(Number(match[1]));
      const target = deps.registry.targetOf(row);

      const query = new URLSearchParams();
      query.set('cols', url.searchParams.get('cols') ?? '120');
      query.set('rows', url.searchParams.get('rows') ?? '32');
      query.set('operateNode', 'local');
      if (kind === 'ssh') query.set('id', url.searchParams.get('id') ?? '');
      if (kind === 'container') {
        query.set('source', 'container');
        query.set('containerid', url.searchParams.get('containerid') ?? '');
        query.set('command', url.searchParams.get('command') || '/bin/sh');
        const user = url.searchParams.get('user');
        if (user) query.set('user', user);
      }
      const base = new URL(target.url);
      base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
      const upstreamUrl = `${base.origin}${base.pathname.replace(/\/+$/, '')}/api/v2/hosts/terminal/${kind}?${query}`;

      wss.handleUpgrade(req, socket, head, (client) => {
        const pending: { data: RawData; binary: boolean }[] = [];
        let upstream: WebSocket | null = null;
        let closed = false;

        const modes: ResolvedAuthMode[] =
          target.authMode !== 'auto'
            ? [target.authMode]
            : target.resolvedAuthMode
              ? [target.resolvedAuthMode]
              : ['hmac-sha256', 'md5'];

        const closeBoth = (reason?: string) => {
          if (closed) return;
          closed = true;
          if (reason && client.readyState === WebSocket.OPEN) client.send(frame('error', reason));
          try {
            client.close();
          } catch {
            /* ignore */
          }
          try {
            upstream?.close();
          } catch {
            /* ignore */
          }
        };

        const connect = (attempt: number) => {
          const mode = modes[attempt]!;
          const ws = new WebSocket(upstreamUrl, {
            headers: { ...buildAuthHeaders(target.apiKey, mode), 'User-Agent': 'ai1Panel' },
            rejectUnauthorized: !target.allowInsecureTls,
            handshakeTimeout: 10_000,
            perMessageDeflate: false,
          });
          upstream = ws;
          ws.on('unexpected-response', (_req, res) => {
            if (res.statusCode === 401 && attempt + 1 < modes.length) {
              ws.removeAllListeners('error');
              ws.terminate();
              connect(attempt + 1);
              return;
            }
            closeBoth(`1Panel rejected the terminal handshake (HTTP ${res.statusCode})`);
          });
          ws.on('open', () => {
            client.send(frame('status', 'connected'));
            for (const m of pending.splice(0)) ws.send(m.data, { binary: m.binary });
            void deps.audit.record({
              action: `terminal.open.${kind}`,
              serverId: row.id,
              serverName: row.name,
              target: kind === 'container' ? url.searchParams.get('containerid') : kind === 'ssh' ? `host #${url.searchParams.get('id')}` : 'local',
              ip: req.socket.remoteAddress ?? null,
            });
          });
          ws.on('message', (data, isBinary) => {
            if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
          });
          ws.on('close', () => closeBoth());
          ws.on('error', (err) => closeBoth(err.message));
        };

        client.on('message', (data, isBinary) => {
          if (upstream && upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: isBinary });
          else if (pending.length < 256) pending.push({ data, binary: isBinary });
        });
        client.on('close', () => closeBoth());
        client.on('error', () => closeBoth());
        connect(0);
      });
    } catch (err) {
      reject(socket, 500, 'Internal Server Error');
      console.error('[terminal] upgrade failed', err);
    }
    return true;
  };
}
