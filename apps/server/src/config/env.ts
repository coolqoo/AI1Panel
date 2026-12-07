import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  masterKey: Buffer;
  pollIntervalMs: number;
  sessionTtlMs: number;
  cookieSecure: 'auto' | boolean;
  webDistDir: string | null;
  isProduction: boolean;
}

function parseMasterKey(raw: string): Buffer {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  const b64 = Buffer.from(value, 'base64');
  if (b64.length === 32) return b64;
  throw new Error('APP_MASTER_KEY must be 32 bytes encoded as 64 hex chars or base64');
}

function loadOrCreateMasterKey(dataDir: string, envValue: string | undefined): Buffer {
  if (envValue && envValue.trim()) return parseMasterKey(envValue);
  const file = join(dataDir, '.master.key');
  if (existsSync(file)) return parseMasterKey(readFileSync(file, 'utf8'));
  const key = randomBytes(32);
  writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* best effort on filesystems without chmod */
  }
  console.log(`[ai1panel] generated master key at ${file} — keep this file together with the database`);
  return key;
}

function intEnv(name: string, fallback: number, min: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const dataDir = resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './data');
  mkdirSync(dataDir, { recursive: true });
  const cookieRaw = (process.env.COOKIE_SECURE ?? 'auto').toLowerCase();
  const webDist = process.env.WEB_DIST_DIR ?? resolve(process.cwd(), '../web/dist');
  return {
    port: intEnv('PORT', 3000, 1),
    host: process.env.HOST ?? '0.0.0.0',
    dataDir,
    dbFile: join(dataDir, 'ai1panel.db'),
    masterKey: overrides.masterKey ?? loadOrCreateMasterKey(dataDir, process.env.APP_MASTER_KEY),
    pollIntervalMs: intEnv('POLL_INTERVAL_MS', 20_000, 5_000),
    sessionTtlMs: intEnv('SESSION_TTL_HOURS', 168, 1) * 3_600_000,
    cookieSecure: cookieRaw === 'true' ? true : cookieRaw === 'false' ? false : 'auto',
    webDistDir: existsSync(join(webDist, 'index.html')) ? webDist : null,
    isProduction: process.env.NODE_ENV === 'production',
    ...overrides,
  };
}
