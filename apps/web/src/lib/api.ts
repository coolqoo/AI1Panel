import { t, type ApiErrorBody, type ApiErrorCode } from '@ai1panel/shared';

export class ApiError extends Error {
  readonly code: ApiErrorCode | 'NETWORK';
  readonly status: number;

  constructor(code: ApiErrorCode | 'NETWORK', message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const UNAUTHORIZED_EVENT = 'ai1p:unauthorized';

const CSRF = { 'X-Requested-With': 'ai1panel' };

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) {
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }
  let body: ApiErrorBody | null = null;
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  const code = body?.error.code ?? 'INTERNAL';
  if (code === 'UNAUTHORIZED' && res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  throw new ApiError(code, body?.error.message ?? res.statusText, res.status);
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = init.method ?? (init.body !== undefined ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? CSRF : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('NETWORK', t('errors.network'), 0);
  }
  return handle<T>(res);
}

export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: CSRF, body: form });
  return handle<T>(res);
}

/** Scoped helper for /api/nodes/:id/... */
export function nodeApi<T = unknown>(nodeId: number, path: string, body?: unknown, method?: string): Promise<T> {
  return api<T>(`/api/nodes/${nodeId}/${path.replace(/^\//, '')}`, { body, method });
}

export function nodeUrl(nodeId: number, path: string): string {
  return `/api/nodes/${nodeId}/${path.replace(/^\//, '')}`;
}

/** Human readable message: translated code, plus panel detail when useful. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'NETWORK') return err.message;
    const base = t(`errors.${err.code}`);
    const translatedDetail = err.message ? t(err.message) : '';
    if (err.code === 'VALIDATION' && translatedDetail && translatedDetail !== err.message) return translatedDetail;
    if (err.code === 'UNAUTHORIZED' && translatedDetail !== err.message) return translatedDetail;
    if (err.code.startsWith('PANEL_') || err.code === 'VALIDATION') {
      return translatedDetail && translatedDetail !== err.code ? `${base}：${translatedDetail}` : base;
    }
    if (translatedDetail && translatedDetail !== err.message) return translatedDetail;
    return base;
  }
  return err instanceof Error ? err.message : String(err);
}
