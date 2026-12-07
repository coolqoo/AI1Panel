import { asc, eq } from 'drizzle-orm';
import {
  maskSecret,
  type AuthMode,
  type ResolvedAuthMode,
  type ServerGroup,
  type ServerInputParsed,
  type ServerNode,
} from '@ai1panel/shared';
import type { Db } from '../db';
import { serverGroups, servers, type ServerRow } from '../db/schema';
import { AppError } from '../lib/errors';
import { OnePanelClient, type PanelTarget } from '../onepanel/client';
import type { SecretBox } from '../security/crypto';

const now = () => new Date().toISOString();

export class ServerRegistry {
  constructor(
    private readonly db: Db,
    private readonly box: SecretBox,
  ) {}

  toNode(row: ServerRow): ServerNode {
    let masked = '';
    try {
      masked = maskSecret(this.box.decrypt(row.apiKeyEnc));
    } catch {
      masked = '••••••••';
    }
    let tags: string[] = [];
    try {
      tags = JSON.parse(row.tagsJson) as string[];
    } catch {
      tags = [];
    }
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      groupId: row.groupId,
      tags,
      authMode: row.authMode as AuthMode,
      resolvedAuthMode: (row.resolvedAuthMode as ResolvedAuthMode | null) ?? null,
      allowInsecureTls: row.allowInsecureTls,
      panelEntrance: row.panelEntrance,
      remark: row.remark,
      apiKeyMasked: masked,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async listRows(): Promise<ServerRow[]> {
    return this.db.select().from(servers).orderBy(asc(servers.sortOrder), asc(servers.id));
  }

  async list(): Promise<ServerNode[]> {
    return (await this.listRows()).map((r) => this.toNode(r));
  }

  async getRow(id: number): Promise<ServerRow> {
    const row = await this.db.select().from(servers).where(eq(servers.id, id)).get();
    if (!row) throw new AppError('NOT_FOUND', `server ${id} not found`);
    return row;
  }

  decryptKey(row: ServerRow): string {
    try {
      return this.box.decrypt(row.apiKeyEnc);
    } catch {
      throw new AppError('INTERNAL', 'stored API key cannot be decrypted (master key changed?)');
    }
  }

  targetOf(row: ServerRow): PanelTarget {
    return {
      url: row.url,
      apiKey: this.decryptKey(row),
      authMode: row.authMode as AuthMode,
      resolvedAuthMode: (row.resolvedAuthMode as ResolvedAuthMode | null) ?? null,
      allowInsecureTls: row.allowInsecureTls,
    };
  }

  clientFor(row: ServerRow): OnePanelClient {
    return new OnePanelClient(this.targetOf(row), (mode) => {
      void this.db.update(servers).set({ resolvedAuthMode: mode }).where(eq(servers.id, row.id)).run();
    });
  }

  async create(input: ServerInputParsed): Promise<ServerNode> {
    if (!input.apiKey) throw new AppError('VALIDATION', 'server.validation.apiKeyRequired');
    await this.assertGroup(input.groupId);
    const ts = now();
    const row = await this.db
      .insert(servers)
      .values({
        name: input.name,
        url: input.url,
        apiKeyEnc: this.box.encrypt(input.apiKey),
        authMode: input.authMode,
        resolvedAuthMode: null,
        allowInsecureTls: input.allowInsecureTls,
        groupId: input.groupId,
        tagsJson: JSON.stringify(input.tags),
        panelEntrance: input.panelEntrance,
        remark: input.remark,
        sortOrder: 0,
        createdAt: ts,
        updatedAt: ts,
      })
      .returning()
      .get();
    return this.toNode(row);
  }

  async update(id: number, input: ServerInputParsed): Promise<ServerNode> {
    const existing = await this.getRow(id);
    await this.assertGroup(input.groupId);
    const connectionChanged =
      existing.url !== input.url || existing.authMode !== input.authMode || !!input.apiKey;
    const row = await this.db
      .update(servers)
      .set({
        name: input.name,
        url: input.url,
        apiKeyEnc: input.apiKey ? this.box.encrypt(input.apiKey) : existing.apiKeyEnc,
        authMode: input.authMode,
        resolvedAuthMode: connectionChanged ? null : existing.resolvedAuthMode,
        allowInsecureTls: input.allowInsecureTls,
        groupId: input.groupId,
        tagsJson: JSON.stringify(input.tags),
        panelEntrance: input.panelEntrance,
        remark: input.remark,
        updatedAt: now(),
      })
      .where(eq(servers.id, id))
      .returning()
      .get();
    return this.toNode(row);
  }

  async remove(id: number): Promise<ServerRow> {
    const row = await this.getRow(id);
    await this.db.delete(servers).where(eq(servers.id, id)).run();
    return row;
  }

  // ---------- groups ----------
  async listGroups(): Promise<ServerGroup[]> {
    const rows = await this.db.select().from(serverGroups).orderBy(asc(serverGroups.sortOrder), asc(serverGroups.id));
    return rows.map((r) => ({ id: r.id, name: r.name, sortOrder: r.sortOrder }));
  }

  async createGroup(name: string, sortOrder: number): Promise<ServerGroup> {
    const r = await this.db.insert(serverGroups).values({ name, sortOrder, createdAt: now() }).returning().get();
    return { id: r.id, name: r.name, sortOrder: r.sortOrder };
  }

  async updateGroup(id: number, name: string, sortOrder: number): Promise<ServerGroup> {
    const r = await this.db.update(serverGroups).set({ name, sortOrder }).where(eq(serverGroups.id, id)).returning().get();
    if (!r) throw new AppError('NOT_FOUND', `group ${id} not found`);
    return { id: r.id, name: r.name, sortOrder: r.sortOrder };
  }

  async removeGroup(id: number): Promise<void> {
    await this.db.update(servers).set({ groupId: null }).where(eq(servers.groupId, id)).run();
    await this.db.delete(serverGroups).where(eq(serverGroups.id, id)).run();
  }

  private async assertGroup(groupId: number | null): Promise<void> {
    if (groupId === null) return;
    const g = await this.db.select().from(serverGroups).where(eq(serverGroups.id, groupId)).get();
    if (!g) throw new AppError('VALIDATION', 'group does not exist');
  }
}
