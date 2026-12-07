import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import * as schema from './schema';

export type Db = SqliteRemoteDatabase<typeof schema>;

export interface DbHandle {
  db: Db;
  sqlite: DatabaseSync;
  close(): void;
}

type ArrayStatement = StatementSync & { setReturnArrays?: (enabled: boolean) => void };

/**
 * Drizzle on top of Node's built-in `node:sqlite` through the stable
 * `sqlite-proxy` driver: no native addon to compile in Docker.
 */
export function openDatabase(file: string): DbHandle {
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  for (const ddl of schema.MIGRATIONS) sqlite.exec(ddl);

  const cache = new Map<string, ArrayStatement>();
  const prepare = (sql: string): ArrayStatement => {
    let stmt = cache.get(sql);
    if (!stmt) {
      stmt = sqlite.prepare(sql) as ArrayStatement;
      stmt.setReturnArrays?.(true);
      cache.set(sql, stmt);
    }
    return stmt;
  };
  const toRow = (row: unknown): unknown[] => (Array.isArray(row) ? row : Object.values(row as Record<string, unknown>));
  type Param = null | number | bigint | string | Uint8Array;
  const normalize = (params: unknown[]): Param[] =>
    params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : (p as Param)));

  const db = drizzle(
    async (sql, params, method) => {
      const stmt = prepare(sql);
      const args = normalize(params);
      if (method === 'run') {
        stmt.run(...args);
        return { rows: [] };
      }
      if (method === 'get') {
        const row = stmt.get(...args);
        return { rows: row === undefined ? (undefined as unknown as unknown[]) : toRow(row) };
      }
      return { rows: stmt.all(...args).map(toRow) };
    },
    { schema },
  );

  return {
    db,
    sqlite,
    close: () => {
      cache.clear();
      sqlite.close();
    },
  };
}
