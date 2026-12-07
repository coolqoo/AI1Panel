import {
  Archive,
  CalendarClock,
  Container,
  Cpu,
  Database,
  FolderTree,
  Gauge,
  Globe,
  LayoutGrid,
  ScrollText,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

/** Resolves the icon names declared in the shared module registry. */
export const MODULE_ICONS: Record<string, LucideIcon> = {
  Gauge,
  Container,
  Globe,
  FolderTree,
  LayoutGrid,
  ScrollText,
  SquareTerminal,
  CalendarClock,
  Database,
  ShieldCheck,
  Archive,
  Wrench,
  Cpu,
  Settings2,
};

export function ModuleIcon({ name, className }: { name: string; className?: string }) {
  const Icon = MODULE_ICONS[name] ?? Gauge;
  return <Icon className={className} />;
}
