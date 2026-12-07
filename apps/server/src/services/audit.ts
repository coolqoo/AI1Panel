import { desc, lt, sql } from 'drizzle-orm';
import type { AuditLogEntry, Paged } from '@ai1panel/shared';
import type { Db } from '../db';
import { auditLogs } from '../db/schema';

export interface AuditInput {
  action: string;
  serverId?: number | null;
  serverName?: string | null;
  target?: string | null;
  status?: 'success' | 'failed';
  detail?: string | null;
  ip?: string | null;
}

const SECRET_PATTERN = /("?(?:api[_-]?key|password|secret|token|privateKey)"?\s*[:=]\s*)"?[^",\s}]+"?/gi;

export function redact(text: string): string {
  return text.replace(SECRET_PATTERN, '$1"***"');
}

export class AuditService {
  constructor(private readonly db: Db) {}

  async record(entry: AuditInput): Promise<void> {
    try {
      await this.db
        .insert(auditLogs)
        .values({
          action: entry.action,
          serverId: entry.serverId ?? null,
          serverName: entry.serverName ?? null,
          target: entry.target ? redact(entry.target).slice(0, 300) : null,
          status: entry.status ?? 'success',
          detail: entry.detail ? redact(entry.detail).slice(0, 1000) : null,
          ip: entry.ip ?? null,
          createdAt: new Date().toISOString(),
        })
        .run();
    } catch (err) {
      console.error('[audit] failed to record', err);
    }
  }

  async list(page: number, pageSize: number): Promise<Paged<AuditLogEntry>> {
    const rows = await this.db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const totalRow = await this.db.select({ n: sql<number>`count(*)` }).from(auditLogs).get();
    return {
      items: rows.map((r) => ({ ...r, status: r.status === 'failed' ? 'failed' : 'success' })),
      total: Number(totalRow?.n ?? 0),
    };
  }

  /** keep the table bounded: drop entries older than `days` */
  async prune(days = 180): Promise<void> {
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    await this.db.delete(auditLogs).where(lt(auditLogs.createdAt, cutoff)).run();
  }
}
