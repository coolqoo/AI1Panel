/**
 * Single source of truth for node-workspace modules.
 * The web app renders navigation + routes from this list; the server mounts the
 * matching router under /api/nodes/:nodeId/<id>. Adding a V2 module means
 * flipping `enabled` and providing both halves.
 */
export type ModuleId =
  | 'overview'
  | 'containers'
  | 'websites'
  | 'files'
  | 'apps'
  | 'logs'
  | 'terminal'
  | 'cronjobs'
  // reserved for later phases
  | 'databases'
  | 'firewall'
  | 'backups'
  | 'toolbox'
  | 'ai'
  | 'settings';

export interface ModuleMeta {
  id: ModuleId;
  /** i18n key for the nav label */
  labelKey: string;
  /** lucide-react icon name, resolved in the web app */
  icon: string;
  /** keyword aliases used by the command palette */
  keywords: string[];
  enabled: boolean;
  /** shown on fleet cards as a quick-entry */
  quickEntry?: boolean;
}

export const MODULE_REGISTRY: readonly ModuleMeta[] = [
  { id: 'overview', labelKey: 'module.overview', icon: 'Gauge', keywords: ['overview', 'monitor', 'gailan', '概览', '监控'], enabled: true, quickEntry: true },
  { id: 'containers', labelKey: 'module.containers', icon: 'Container', keywords: ['docker', 'container', 'compose', 'rongqi', '容器'], enabled: true, quickEntry: true },
  { id: 'websites', labelKey: 'module.websites', icon: 'Globe', keywords: ['website', 'site', 'ssl', 'nginx', 'wangzhan', '网站', '证书'], enabled: true, quickEntry: true },
  { id: 'files', labelKey: 'module.files', icon: 'FolderTree', keywords: ['file', 'files', 'wenjian', '文件'], enabled: true, quickEntry: true },
  { id: 'apps', labelKey: 'module.apps', icon: 'LayoutGrid', keywords: ['app', 'store', 'yingyong', '应用'], enabled: true },
  { id: 'logs', labelKey: 'module.logs', icon: 'ScrollText', keywords: ['log', 'logs', 'rizhi', '日志'], enabled: true },
  { id: 'terminal', labelKey: 'module.terminal', icon: 'SquareTerminal', keywords: ['terminal', 'shell', 'ssh', 'zhongduan', '终端'], enabled: true, quickEntry: true },
  { id: 'cronjobs', labelKey: 'module.cronjobs', icon: 'CalendarClock', keywords: ['cron', 'cronjob', 'schedule', 'jihua', '计划任务'], enabled: true },
  { id: 'databases', labelKey: 'module.databases', icon: 'Database', keywords: ['mysql', 'postgres', 'redis', '数据库'], enabled: false },
  { id: 'firewall', labelKey: 'module.firewall', icon: 'ShieldCheck', keywords: ['firewall', 'ssh', '防火墙'], enabled: false },
  { id: 'backups', labelKey: 'module.backups', icon: 'Archive', keywords: ['backup', 'snapshot', '备份'], enabled: false },
  { id: 'toolbox', labelKey: 'module.toolbox', icon: 'Wrench', keywords: ['toolbox', '工具箱'], enabled: false },
  { id: 'ai', labelKey: 'module.ai', icon: 'Cpu', keywords: ['ai', 'ollama', 'gpu'], enabled: false },
  { id: 'settings', labelKey: 'module.settings', icon: 'Settings2', keywords: ['settings', '面板设置'], enabled: false },
] as const;

export const ENABLED_MODULES = MODULE_REGISTRY.filter((m) => m.enabled);

export function isModuleId(value: string): value is ModuleId {
  return MODULE_REGISTRY.some((m) => m.id === value);
}
