import {
  LOAD_THRESHOLDS,
  type FleetSummary,
  type HeartbeatSample,
  type NodeHeartbeat,
  type NodeInfo,
  type NodeMetrics,
  type OpDashboardBase,
  type OpDashboardCurrent,
  type ServerTestResult,
} from '@ai1panel/shared';
import type { ServerRow } from '../db/schema';
import { isAppError } from '../lib/errors';
import { OnePanelClient, type PanelTarget } from '../onepanel/client';
import type { ServerRegistry } from './servers';

const HISTORY_SIZE = 24;
const PROBE_TIMEOUT = 6_000;
const CONCURRENCY = 6;

interface NodeState {
  heartbeat: NodeHeartbeat;
  lastNet: { t: number; sent: number; recv: number } | null;
  infoFetchedAt: number;
}

function emptyHeartbeat(nodeId: number): NodeHeartbeat {
  return { nodeId, status: 'unknown', latencyMs: null, checkedAt: null, error: null, info: null, metrics: null, history: [] };
}

function sampleTimeMs(shotTime: string | undefined, fallback: number): number {
  if (shotTime) {
    const parsed = Date.parse(shotTime);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function pickRootDisk(cur: OpDashboardCurrent) {
  const disks = cur.diskData ?? [];
  return disks.find((d) => d.path === '/') ?? disks[0] ?? null;
}

export function toInfo(base: OpDashboardBase): NodeInfo {
  return {
    hostname: base.hostname ?? '',
    os: base.prettyDistro || [base.platform, base.platformVersion].filter(Boolean).join(' ') || base.os || '',
    platform: base.platform ?? '',
    platformVersion: base.platformVersion ?? '',
    kernelArch: base.kernelArch ?? '',
    kernelVersion: base.kernelVersion ?? '',
    cpuCores: base.cpuCores ?? 0,
    cpuLogicalCores: base.cpuLogicalCores ?? 0,
    cpuModelName: base.cpuModelName ?? '',
    ipV4Addr: base.ipV4Addr ?? '',
    websiteNumber: base.websiteNumber ?? 0,
    databaseNumber: base.databaseNumber ?? 0,
    cronjobNumber: base.cronjobNumber ?? 0,
    appInstalledNumber: base.appInstalledNumber ?? 0,
  };
}

async function runLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift()!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/**
 * Background heartbeat for the fleet wall. Keeps the latest snapshot plus a
 * short ring buffer per node in memory so the overview responds instantly and
 * one slow node never blocks the others.
 */
export class FleetPoller {
  readonly #states = new Map<number, NodeState>();
  readonly #inflight = new Map<number, Promise<void>>();
  #timer: NodeJS.Timeout | null = null;
  #running = false;

  constructor(
    private readonly registry: ServerRegistry,
    readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.#running) return;
    this.#running = true;
    const tick = async () => {
      await this.refreshAll().catch((err) => console.error('[poller]', err));
      if (this.#running) this.#timer = setTimeout(tick, this.intervalMs);
    };
    void tick();
  }

  stop(): void {
    this.#running = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  get(nodeId: number): NodeHeartbeat {
    return this.#states.get(nodeId)?.heartbeat ?? emptyHeartbeat(nodeId);
  }

  forget(nodeId: number): void {
    this.#states.delete(nodeId);
  }

  async refreshAll(): Promise<void> {
    const rows = await this.registry.listRows();
    const ids = new Set(rows.map((r) => r.id));
    for (const id of this.#states.keys()) if (!ids.has(id)) this.#states.delete(id);
    await runLimited(rows, CONCURRENCY, (row) => this.probe(row));
  }

  async refreshNode(nodeId: number): Promise<NodeHeartbeat> {
    const row = await this.registry.getRow(nodeId);
    await this.probe(row);
    return this.get(nodeId);
  }

  summarize(nodeIds: number[]): FleetSummary {
    const beats = nodeIds.map((id) => this.get(id));
    const withMetrics = beats.filter((b) => b.metrics && b.status !== 'offline');
    return {
      total: beats.length,
      online: beats.filter((b) => b.status === 'online').length,
      degraded: beats.filter((b) => b.status === 'degraded').length,
      offline: beats.filter((b) => b.status === 'offline').length,
      avgCpu: withMetrics.length ? withMetrics.reduce((s, b) => s + b.metrics!.cpuPercent, 0) / withMetrics.length : null,
      memUsed: withMetrics.reduce((s, b) => s + b.metrics!.memUsed, 0),
      memTotal: withMetrics.reduce((s, b) => s + b.metrics!.memTotal, 0),
    };
  }

  private probe(row: ServerRow): Promise<void> {
    const existing = this.#inflight.get(row.id);
    if (existing) return existing;
    const p = this.doProbe(row).finally(() => this.#inflight.delete(row.id));
    this.#inflight.set(row.id, p);
    return p;
  }

  private async doProbe(row: ServerRow): Promise<void> {
    const state: NodeState = this.#states.get(row.id) ?? { heartbeat: emptyHeartbeat(row.id), lastNet: null, infoFetchedAt: 0 };
    this.#states.set(row.id, state);
    const started = Date.now();
    try {
      const client = this.registry.clientFor(row);
      const needInfo = !state.heartbeat.info || started - state.infoFetchedAt > 10 * 60_000;
      let current: OpDashboardCurrent;
      if (needInfo) {
        const base = await client.get<OpDashboardBase>('/dashboard/base/all/all', { timeoutMs: PROBE_TIMEOUT });
        state.heartbeat.info = toInfo(base);
        state.infoFetchedAt = started;
        current = base.currentInfo;
      } else {
        current = await client.get<OpDashboardCurrent>('/dashboard/current/all/all', { timeoutMs: PROBE_TIMEOUT });
      }
      const latency = Date.now() - started;
      const metrics = this.toMetrics(current, state);
      const sample: HeartbeatSample = { t: Date.now(), cpu: metrics.cpuPercent, mem: metrics.memPercent, rx: metrics.netRxRate, tx: metrics.netTxRate };
      const history = [...state.heartbeat.history, sample].slice(-HISTORY_SIZE);
      const hot =
        metrics.cpuPercent >= LOAD_THRESHOLDS.danger ||
        metrics.memPercent >= LOAD_THRESHOLDS.danger ||
        metrics.diskPercent >= LOAD_THRESHOLDS.danger ||
        latency >= LOAD_THRESHOLDS.slowLatencyMs;
      state.heartbeat = {
        ...state.heartbeat,
        status: hot ? 'degraded' : 'online',
        latencyMs: latency,
        checkedAt: new Date().toISOString(),
        error: null,
        metrics,
        history,
      };
    } catch (err) {
      state.heartbeat = {
        ...state.heartbeat,
        status: 'offline',
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        error: isAppError(err) ? `${err.code}: ${err.message}` : String(err),
      };
      state.lastNet = null;
    }
  }

  private toMetrics(cur: OpDashboardCurrent, state: NodeState): NodeMetrics {
    const t = sampleTimeMs(cur.shotTime, Date.now());
    const recv = cur.netBytesRecv ?? 0;
    const sent = cur.netBytesSent ?? 0;
    let rx = 0;
    let tx = 0;
    if (state.lastNet && t > state.lastNet.t) {
      const dt = (t - state.lastNet.t) / 1000;
      rx = Math.max(0, (recv - state.lastNet.recv) / dt);
      tx = Math.max(0, (sent - state.lastNet.sent) / dt);
    }
    state.lastNet = { t, sent, recv };
    const disk = pickRootDisk(cur);
    return {
      cpuPercent: cur.cpuUsedPercent ?? 0,
      memPercent: cur.memoryUsedPercent ?? 0,
      memUsed: cur.memoryUsed ?? 0,
      memTotal: cur.memoryTotal ?? 0,
      diskPercent: disk?.usedPercent ?? 0,
      diskUsed: disk?.used ?? 0,
      diskTotal: disk?.total ?? 0,
      load1: cur.load1 ?? 0,
      load5: cur.load5 ?? 0,
      load15: cur.load15 ?? 0,
      netRxRate: rx,
      netTxRate: tx,
      uptime: cur.uptime ?? 0,
      procs: cur.procs ?? 0,
    };
  }
}

/** One-off connectivity test used by the server form (no persistence). */
export async function testConnection(target: PanelTarget): Promise<ServerTestResult> {
  const started = Date.now();
  const client = new OnePanelClient({ ...target, resolvedAuthMode: null });
  try {
    const base = await client.get<OpDashboardBase>('/dashboard/base/all/all', { timeoutMs: 8_000 });
    const info = toInfo(base);
    return {
      ok: true,
      latencyMs: Date.now() - started,
      resolvedAuthMode: client.target.authMode === 'auto' ? client.target.resolvedAuthMode : client.target.authMode,
      hostname: info.hostname,
      os: info.os,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: null,
      resolvedAuthMode: null,
      hostname: null,
      os: null,
      error: isAppError(err) ? `${err.code}: ${err.message}` : String(err),
    };
  }
}
