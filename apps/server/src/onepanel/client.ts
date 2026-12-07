import { Agent, fetch, FormData, type Dispatcher, type Response } from 'undici';
import type { AuthMode, ResolvedAuthMode } from '@ai1panel/shared';
import { AppError } from '../lib/errors';
import { buildAuthHeaders } from './signer';

export interface PanelTarget {
  url: string;
  apiKey: string;
  authMode: AuthMode;
  resolvedAuthMode: ResolvedAuthMode | null;
  allowInsecureTls: boolean;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT = 15_000;

// one shared agent per TLS policy; insecure agent is only used for opted-in nodes
const secureAgent = new Agent({ connect: { timeout: 8_000 }, keepAliveTimeout: 30_000 });
const insecureAgent = new Agent({ connect: { timeout: 8_000, rejectUnauthorized: false }, keepAliveTimeout: 30_000 });

export function dispatcherFor(target: Pick<PanelTarget, 'allowInsecureTls'>): Dispatcher {
  return target.allowInsecureTls ? insecureAgent : secureAgent;
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_UNTRUSTED',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'EPROTO',
]);
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'EAI_AGAIN', 'UND_ERR_SOCKET']);
const TIMEOUT_CODES = new Set(['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT']);

function errorCode(err: unknown): string | undefined {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    const c = cur as { code?: unknown; cause?: unknown; name?: unknown };
    if (typeof c.code === 'string') return c.code;
    if (c.name === 'TimeoutError' || c.name === 'AbortError') return String(c.name);
    cur = c.cause;
  }
  return undefined;
}

export function mapNetworkError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const code = errorCode(err) ?? '';
  const detail = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err);
  if (TLS_CODES.has(code) || /certificate|ssl|tls/i.test(detail)) return new AppError('PANEL_TLS', detail);
  if (TIMEOUT_CODES.has(code) || code === 'TimeoutError') return new AppError('PANEL_TIMEOUT', detail);
  if (code === 'AbortError') return new AppError('PANEL_TIMEOUT', 'request aborted');
  if (UNREACHABLE_CODES.has(code)) return new AppError('PANEL_UNREACHABLE', `${code}: ${detail}`);
  return new AppError('PANEL_UNREACHABLE', detail);
}

interface Envelope {
  code?: number;
  message?: string;
  data?: unknown;
}

function buildUrl(base: string, path: string, query?: RequestOptions['query']): string {
  const url = new URL(`${base.replace(/\/+$/, '')}/api/v2${path}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  }
  return url.toString();
}

/**
 * Thin, typed client for one 1Panel node. Handles signing, per-node TLS policy,
 * `auto` signature negotiation and the `{code,message,data}` envelope.
 */
export class OnePanelClient {
  readonly target: PanelTarget;
  readonly #onResolved?: (mode: ResolvedAuthMode) => void;

  constructor(target: PanelTarget, onResolved?: (mode: ResolvedAuthMode) => void) {
    this.target = target;
    this.#onResolved = onResolved;
  }

  get modeOrder(): ResolvedAuthMode[] {
    const { authMode, resolvedAuthMode } = this.target;
    if (authMode !== 'auto') return [authMode];
    if (resolvedAuthMode) return [resolvedAuthMode, resolvedAuthMode === 'md5' ? 'hmac-sha256' : 'md5'];
    return ['hmac-sha256', 'md5'];
  }

  authHeaders(mode: ResolvedAuthMode = this.modeOrder[0]!): Record<string, string> {
    return buildAuthHeaders(this.target.apiKey, mode);
  }

  /** Low-level request returning the raw undici Response (for streams, downloads). */
  async raw(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
    if (!this.target.apiKey) throw new AppError('PANEL_AUTH', 'API key is empty');
    const url = buildUrl(this.target.url, path, opts.query);
    const order = this.modeOrder;
    let last: Response | null = null;
    for (let i = 0; i < order.length; i += 1) {
      const mode = order[i]!;
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'ai1Panel',
        ...this.authHeaders(mode),
        ...opts.headers,
      };
      let body: string | FormData | undefined;
      if (opts.form) {
        body = opts.form;
      } else if (opts.body !== undefined) {
        body = JSON.stringify(opts.body);
        headers['Content-Type'] = 'application/json';
      }
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT);
      const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
      let res: Response;
      try {
        res = await fetch(url, { method, headers, body, signal, dispatcher: dispatcherFor(this.target) });
      } catch (err) {
        throw mapNetworkError(err);
      }
      // only retry with the other signature on auth failure and when nothing else is left to try
      if (res.status === 401 && i < order.length - 1) {
        await res.body?.cancel().catch(() => undefined);
        last = res;
        continue;
      }
      if (res.status !== 401 && this.target.authMode === 'auto' && this.target.resolvedAuthMode !== mode) {
        this.target.resolvedAuthMode = mode;
        this.#onResolved?.(mode);
      }
      return res;
    }
    return last!;
  }

  /** JSON request; unwraps the envelope and throws AppError on failures. */
  async request<T = unknown>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.raw(method, path, opts);
    return (await OnePanelClient.unwrap(res)) as T;
  }

  get<T = unknown>(path: string, opts?: RequestOptions) {
    return this.request<T>('GET', path, opts);
  }

  post<T = unknown>(path: string, body?: unknown, opts?: RequestOptions) {
    return this.request<T>('POST', path, { ...opts, body: body ?? {} });
  }

  static async unwrap(res: Response): Promise<unknown> {
    const text = await res.text();
    let json: Envelope | null = null;
    try {
      json = text ? (JSON.parse(text) as Envelope) : null;
    } catch {
      json = null;
    }
    if (res.status === 401 || res.status === 403) {
      throw new AppError('PANEL_AUTH', json?.message || `HTTP ${res.status}`);
    }
    if (!json) {
      if (res.ok && !text) return null;
      // IP whitelist / bind-domain / security-entrance rejections come back as HTML
      const hint = /<html/i.test(text) ? 'panel returned an HTML page (IP whitelist, bind domain or wrong URL?)' : text.slice(0, 200);
      throw new AppError(res.ok ? 'PANEL_ERROR' : res.status >= 500 ? 'PANEL_ERROR' : 'PANEL_AUTH', `HTTP ${res.status}: ${hint}`);
    }
    if (!res.ok || (typeof json.code === 'number' && json.code !== 200 && json.code !== 0)) {
      const code = json.code === 401 || json.code === 403 ? 'PANEL_AUTH' : 'PANEL_ERROR';
      throw new AppError(code, json.message || `HTTP ${res.status}`);
    }
    return json.data ?? null;
  }
}

export { FormData };
