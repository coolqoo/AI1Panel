import { useEffect, useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useNavigate } from 'react-router';
import { Moon, Search, Server, ShieldCheck, Sun } from 'lucide-react';
import { ENABLED_MODULES, t } from '@ai1panel/shared';
import { useFleet } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { ModuleIcon } from './module-icon';
import { Status } from './primitives';

/** All query tokens must appear somewhere in the item's search text. */
function tokenFilter(value: string, search: string, keywords?: string[]): number {
  const hay = `${value} ${(keywords ?? []).join(' ')}`.toLowerCase();
  const tokens = search.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.every((tk) => hay.includes(tk)) ? 1 : 0;
}

export function useCommandPaletteHotkey(setOpen: (fn: (o: boolean) => boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);
}

/**
 * Cmd/Ctrl+K: jump to any node or any node's module ("hk 容器"), toggle the
 * theme, open security settings.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const { data } = useFleet(30_000);
  const { resolved, toggle } = useTheme();
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) setSearch('');
  }, [open]);

  const nodes = useMemo(() => data?.nodes ?? [], [data]);
  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  const groupName = (id: number | null) => data?.groups.find((g) => g.id === id)?.name ?? '';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="anim-fade fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content className="anim-pop fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-2xl shadow-black/25">
          <DialogPrimitive.Title className="sr-only">{t('common.commandPalette')}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t('common.commandHint')}</DialogPrimitive.Description>
          <Command filter={tokenFilter} loop>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 shrink-0 text-muted" />
              <Command.Input
                value={search}
                onValueChange={setSearch}
                placeholder={t('common.commandHint')}
                className="h-12 w-full bg-transparent text-body text-fg outline-none placeholder:text-muted"
              />
            </div>
            <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-body text-muted">{t('common.noResults')}</Command.Empty>

              <Command.Group heading={t('fleet.title')} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:text-muted">
                {nodes.map(({ node, heartbeat }) => (
                  <Command.Item
                    key={`n${node.id}`}
                    value={`node-${node.id} ${node.name} ${node.url}`}
                    keywords={[...node.tags, groupName(node.groupId), heartbeat.info?.hostname ?? '']}
                    onSelect={() => go(`/nodes/${node.id}/overview`)}
                    className="flex h-10 cursor-default items-center gap-3 rounded-md px-2.5 text-body data-[selected=true]:bg-subtle"
                  >
                    <Server className="size-4 text-muted" />
                    <span className="font-medium">{node.name}</span>
                    <span className="truncate font-mono text-meta text-muted">{node.url.replace(/^https?:\/\//, '')}</span>
                    <span className="ml-auto">
                      <Status tone={heartbeat.status === 'online' ? 'ok' : heartbeat.status === 'degraded' ? 'warn' : heartbeat.status === 'offline' ? 'danger' : 'idle'}>
                        {t(`fleet.status.${heartbeat.status}`)}
                      </Status>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>

              {search.trim() && (
                <Command.Group heading={t('module.switchNode')} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:text-muted">
                  {nodes.flatMap(({ node }) =>
                    ENABLED_MODULES.filter((m) => m.id !== 'overview').map((m) => (
                      <Command.Item
                        key={`n${node.id}-${m.id}`}
                        value={`node-${node.id}-${m.id} ${node.name} ${t(m.labelKey)}`}
                        keywords={[...m.keywords, ...node.tags, groupName(node.groupId)]}
                        onSelect={() => go(`/nodes/${node.id}/${m.id}`)}
                        className="flex h-10 cursor-default items-center gap-3 rounded-md px-2.5 text-body data-[selected=true]:bg-subtle"
                      >
                        <ModuleIcon name={m.icon} className="size-4 text-muted" />
                        <span>
                          {node.name}
                          <span className="text-muted"> / </span>
                          {t(m.labelKey)}
                        </span>
                      </Command.Item>
                    )),
                  )}
                </Command.Group>
              )}

              <Command.Group heading={t('common.actions')} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:text-muted">
                <Command.Item
                  value="toggle theme 主题 深色 浅色"
                  onSelect={() => {
                    toggle();
                    onOpenChange(false);
                  }}
                  className="flex h-10 cursor-default items-center gap-3 rounded-md px-2.5 text-body data-[selected=true]:bg-subtle"
                >
                  {resolved === 'dark' ? <Sun className="size-4 text-muted" /> : <Moon className="size-4 text-muted" />}
                  {t('common.toggleTheme')}
                </Command.Item>
                <Command.Item
                  value="security 安全 2fa 密码 审计"
                  onSelect={() => go('/security')}
                  className="flex h-10 cursor-default items-center gap-3 rounded-md px-2.5 text-body data-[selected=true]:bg-subtle"
                >
                  <ShieldCheck className="size-4 text-muted" />
                  {t('common.security')}
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
