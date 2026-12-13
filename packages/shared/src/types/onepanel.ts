/**
 * Subsets of 1Panel V2 DTOs (upstream `agent/app/dto`) that the console renders.
 * The BFF unwraps the `{code, message, data}` envelope and returns `data` as-is,
 * so these types mirror upstream JSON field names exactly.
 */

// ---------- dashboard ----------
export interface OpDiskInfo {
  path: string;
  type: string;
  device: string;
  total: number;
  free: number;
  used: number;
  usedPercent: number;
  inodesUsedPercent?: number;
}

export interface OpProcess {
  name: string;
  pid: number;
  percent: number;
  memory: number;
  cmd: string;
  user: string;
}

export interface OpDashboardCurrent {
  uptime: number;
  timeSinceUptime: string;
  procs: number;
  load1: number;
  load5: number;
  load15: number;
  loadUsagePercent: number;
  cpuPercent: number[];
  cpuUsedPercent: number;
  cpuUsed: number;
  cpuTotal: number;
  memoryTotal: number;
  memoryUsed: number;
  memoryFree: number;
  memoryCache: number;
  memoryAvailable: number;
  memoryUsedPercent: number;
  swapMemoryTotal: number;
  swapMemoryUsed: number;
  swapMemoryUsedPercent: number;
  ioReadBytes: number;
  ioWriteBytes: number;
  diskData: OpDiskInfo[] | null;
  netBytesSent: number;
  netBytesRecv: number;
  topCPUItems?: OpProcess[] | null;
  topMemItems?: OpProcess[] | null;
  shotTime: string;
}

export interface OpDashboardBase {
  websiteNumber: number;
  databaseNumber: number;
  cronjobNumber: number;
  appInstalledNumber: number;
  hostname: string;
  os: string;
  platform: string;
  platformFamily: string;
  platformVersion: string;
  prettyDistro?: string;
  kernelArch: string;
  kernelVersion: string;
  virtualizationSystem: string;
  ipV4Addr: string;
  cpuCores: number;
  cpuLogicalCores: number;
  cpuModelName: string;
  currentInfo: OpDashboardCurrent;
}

// ---------- containers ----------
export type ContainerState = 'created' | 'running' | 'paused' | 'restarting' | 'removing' | 'exited' | 'dead';

export interface OpContainer {
  containerID: string;
  name: string;
  imageID: string;
  imageName: string;
  createTime: string;
  state: ContainerState | string;
  runTime: string;
  network: string[] | null;
  ports: string[] | null;
  isFromApp: boolean;
  isFromCompose: boolean;
  appName: string;
  appInstallName: string;
  websites: string[] | null;
  isPinned: boolean;
  description: string;
}

export interface OpContainerStats {
  containerID: string;
  containerName: string;
  cpuPercent: number;
  memoryUsage: number;
  memoryLimit: number;
  memoryPercent: number;
}

export type ContainerOperation = 'start' | 'stop' | 'restart' | 'kill' | 'pause' | 'unpause' | 'remove';

export interface OpComposeContainer {
  containerID: string;
  name: string;
  createTime: string;
  state: string;
  ports: string[] | null;
}

export interface OpCompose {
  name: string;
  createdAt: string;
  createdBy: string;
  containerCount: number;
  runningCount: number;
  configFile: string;
  workdir: string;
  composeFileExists: boolean;
  path: string;
  containers: OpComposeContainer[] | null;
  env: string;
}

export type ComposeOperation = 'up' | 'start' | 'restart' | 'stop' | 'down' | 'delete' | 'rebuild';

export interface OpImage {
  id: string;
  createdAt: string;
  isUsed: boolean;
  tags: string[] | null;
  size: number;
}

export interface OpNetwork {
  id: string;
  name: string;
  driver: string;
  ipamDriver: string;
  subnet: string;
  gateway: string;
  createdAt: string;
  attachable: boolean;
}

export interface OpVolume {
  name: string;
  driver: string;
  mountpoint: string;
  createdAt: string;
}

// ---------- websites ----------
export interface OpWebsite {
  id: number;
  createdAt: string;
  protocol: string;
  primaryDomain: string;
  type: string;
  alias: string;
  remark: string;
  status: string;
  expireDate: string;
  sitePath: string;
  appName: string;
  runtimeName: string;
  sslExpireDate: string;
  sslStatus: string;
  runtimeType: string;
  favorite: boolean;
}

export interface OpSsl {
  id: number;
  createdAt: string;
  primaryDomain: string;
  domains: string;
  type: string;
  provider: string;
  organization: string;
  autoRenew: boolean;
  expireDate: string;
  startDate: string;
  status: string;
  message: string;
  keyType: string;
  description: string;
}

export interface OpWebsiteLog {
  enable: boolean;
  content: string;
  end: boolean;
  path: string;
}

// ---------- files ----------
export interface OpFileInfo {
  path: string;
  name: string;
  user: string;
  group: string;
  extension: string;
  content: string;
  size: number;
  isDir: boolean;
  isSymlink: boolean;
  isHidden: boolean;
  linkPath: string;
  type: string;
  mode: string;
  mimeType: string;
  modTime: string;
  items: OpFileInfo[] | null;
  itemTotal: number;
}

// ---------- apps ----------
export interface OpAppInstalled {
  id: number;
  name: string;
  appID: number;
  version: string;
  status: string;
  message: string;
  httpPort: number;
  httpsPort: number;
  path: string;
  canUpdate: boolean;
  icon: string;
  appName: string;
  appKey: string;
  appType: string;
  appStatus: string;
  webUI: string;
  createdAt: string;
  container: string;
  serviceName: string;
}

export interface OpAppVersion {
  detailId: number;
  version: string;
  dockerCompose: string;
}

export type AppOperation = 'start' | 'stop' | 'restart' | 'rebuild' | 'sync' | 'upgrade' | 'delete';

export interface OpAppItem {
  id: number;
  name: string;
  key: string;
  icon?: string;
  description: string;
  status: string;
  installed: boolean;
  limit: number;
  tags: string[] | null;
  recommend: number;
  type: string;
}

export interface OpAppTag {
  key: string;
  name: string;
}

// ---------- logs ----------
export interface OpOperationLog {
  id: number;
  source: string;
  user: string;
  ip: string;
  path: string;
  method: string;
  status: string;
  message: string;
  detailZH: string;
  detailEN: string;
  createdAt: string;
}

export interface OpLoginLog {
  id: number;
  ip: string;
  user?: string;
  address: string;
  agent: string;
  status: string;
  message: string;
  createdAt: string;
}

// ---------- cronjobs ----------
export interface OpCronjob {
  id: number;
  name: string;
  type: string;
  groupID: number;
  specCustom: boolean;
  spec: string;
  executor: string;
  scriptMode: string;
  script: string;
  command: string;
  containerName: string;
  user: string;
  retainCopies: number;
  retryTimes: number;
  timeout: number;
  lastRecordStatus: string;
  lastRecordTime: string;
  status: string;
}

export interface OpCronjobRecord {
  id: number;
  cronjobID: number;
  taskID: string;
  startTime: string;
  records: string;
  status: string;
  message: string;
  interval: number;
  file: string;
}

/** minimal shell-cronjob form the console supports creating/editing */
export interface CronjobShellInput {
  id?: number;
  name: string;
  spec: string;
  script: string;
  timeout: number;
  retainCopies: number;
}

// ---------- terminal ----------
export type TerminalKind = 'local' | 'container' | 'ssh';

export interface OpTerminalHost {
  id: number;
  name: string;
  addr: string;
  port: number;
  user: string;
  groupBelong?: string;
  description?: string;
}

export interface CleanupItem {
  id: string;
  createdAt: string;
  tag?: string;
  size?: number;
  mountpoint?: string;
  anonymous?: boolean;
}

export interface CleanupPreview {
  ticket: string;
  node: { name: string; url: string };
  items: CleanupItem[];
  total: number;
}

export interface CleanupResult {
  id: string;
  status: 'removed' | 'changed' | 'unknown';
}
