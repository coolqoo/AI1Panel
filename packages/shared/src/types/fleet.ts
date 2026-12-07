import type { ServerGroup, ServerNode } from '../schemas/server';

export type NodeStatus = 'online' | 'degraded' | 'offline' | 'unknown';

export interface HeartbeatSample {
  /** epoch ms */
  t: number;
  cpu: number;
  mem: number;
  /** bytes per second */
  rx: number;
  tx: number;
}

export interface NodeInfo {
  hostname: string;
  os: string;
  platform: string;
  platformVersion: string;
  kernelArch: string;
  kernelVersion: string;
  cpuCores: number;
  cpuLogicalCores: number;
  cpuModelName: string;
  ipV4Addr: string;
  websiteNumber: number;
  databaseNumber: number;
  cronjobNumber: number;
  appInstalledNumber: number;
}

export interface NodeMetrics {
  cpuPercent: number;
  memPercent: number;
  memUsed: number;
  memTotal: number;
  diskPercent: number;
  diskUsed: number;
  diskTotal: number;
  load1: number;
  load5: number;
  load15: number;
  netRxRate: number;
  netTxRate: number;
  uptime: number;
  procs: number;
}

export interface NodeHeartbeat {
  nodeId: number;
  status: NodeStatus;
  latencyMs: number | null;
  checkedAt: string | null;
  error: string | null;
  info: NodeInfo | null;
  metrics: NodeMetrics | null;
  history: HeartbeatSample[];
}

export interface FleetNodeEntry {
  node: ServerNode;
  heartbeat: NodeHeartbeat;
}

export interface FleetSummary {
  total: number;
  online: number;
  degraded: number;
  offline: number;
  avgCpu: number | null;
  memUsed: number;
  memTotal: number;
}

export interface FleetOverview {
  nodes: FleetNodeEntry[];
  groups: ServerGroup[];
  summary: FleetSummary;
  pollIntervalMs: number;
  generatedAt: string;
}

/** thresholds shared by poller (degraded detection) and UI (bar colours) */
export const LOAD_THRESHOLDS = {
  warn: 75,
  danger: 90,
  slowLatencyMs: 1500,
} as const;
