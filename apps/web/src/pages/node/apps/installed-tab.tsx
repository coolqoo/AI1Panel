import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, ExternalLink, Hammer, MoreHorizontal, Play, RefreshCcw, RotateCcw, Square, Trash2 } from 'lucide-react';
import { formatDateTime, t, type AppOperation, type OpAppInstalled } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Segmented } from '@/components/ui/segmented';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { Mono, Spinner, Status } from '@/components/ops/primitives';
import { ResourceList, PAGE_SIZE, useListSearch } from '@/components/ops/resource-list';
import { appTone, isTransient } from './shared';
import { AppUpgradeSheet } from './upgrade-sheet';

function statusLabel(status: string): string {
  if (!status) return '–';
  const key = `apps.status.${status}`;
  const out = t(key);
  return out === key ? status : out;
}

function webUiHref(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `http://${url}`;
}

export function InstalledTab() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const search = useListSearch();
  const { page, setPage, term: name } = search;
  const [filter, setFilter] = useState<'all' | 'updatable'>('all');
  const [upgrading, setUpgrading] = useState<OpAppInstalled | null>(null);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'apps', 'installed', { page, name, update: filter === 'updatable' }),
    queryFn: () =>
      nodeApi<{ items: OpAppInstalled[]; total: number }>(nodeId, 'apps/installed', {
        page,
        pageSize: PAGE_SIZE,
        name,
        update: filter === 'updatable',
      }),
    // keep polling while an app is mid-transition (installing, restarting, upgrading...)
    refetchInterval: (query) => (query.state.data?.items.some((a) => isTransient(a.status)) ? 3_000 : false),
  });

  const op = useAction(
    (v: { app: OpAppInstalled; operate: Exclude<AppOperation, 'upgrade'> }) =>
      nodeApi(nodeId, 'apps/installed/op', { installId: v.app.id, operate: v.operate, name: v.app.name }),
    {
      success: (v) => (v.operate === 'delete' ? t('apps.uninstalled') : t('apps.opStarted', { op: t(`apps.op.${v.operate}`) })),
      invalidate: [qk.node(nodeId, 'apps')],
    },
  );

  const syncStore = useAction(() => nodeApi(nodeId, 'apps/sync/remote', {}), {
    success: t('apps.syncStoreStarted'),
    invalidate: [qk.node(nodeId, 'apps')],
  });

  const onUninstall = async (app: OpAppInstalled) => {
    const ok = await confirm({
      title: t('apps.uninstallTitle'),
      body: t('apps.uninstallConfirm', { name: app.name }),
      confirmText: t('apps.op.delete'),
      danger: true,
    });
    if (ok) op.mutate({ app, operate: 'delete' });
  };

  const interrupt = async (app: OpAppInstalled, operate: 'stop' | 'restart' | 'rebuild') => {
    const label = t(`apps.op.${operate}`);
    if (await confirm({ title: label, body: t('apps.interrupt', { op: label, name: app.name }), confirmText: label })) {
      op.mutate({ app, operate });
    }
  };

  return (
    <>
      <ResourceList
        query={q}
        search={search}
        placeholder={t('apps.searchPlaceholder')}
        empty={t('apps.empty')}
        emptyBody={t('apps.emptyBody')}
        resetFilters={filter === 'updatable' ? () => setFilter('all') : undefined}
        controls={
          <Segmented
            size="sm"
            value={filter}
            onChange={(v) => { setFilter(v); setPage(1); }}
            aria-label={t('apps.tabs.installed')}
            options={[
              { value: 'all', label: t('apps.filterAll') },
              { value: 'updatable', label: t('apps.filterUpdatable') },
            ]}
          />
        }
        actions={
          <Button variant="secondary" size="sm" disabled={syncStore.isPending} onClick={() => syncStore.mutate()}>
            {syncStore.isPending ? <Spinner /> : <RefreshCcw />}
            {t('apps.syncStore')}
          </Button>
        }
      >
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th className="hidden sm:table-cell">{t('apps.version')}</Th>
                <Th>{t('common.status')}</Th>
                <Th className="hidden sm:table-cell">{t('apps.port')}</Th>
                <Th className="hidden md:table-cell">{t('apps.installedPath')}</Th>
                <Th className="hidden xl:table-cell">{t('common.createdAt')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((app) => {
                const running = app.status === 'Running';
                const ports = [app.httpPort, app.httpsPort].filter((port) => port > 0).join(' / ');
                const busy = isTransient(app.status) || (op.isPending && op.variables?.app.id === app.id);
                const status = <Status tone={appTone(app.status)}>{statusLabel(app.status)}</Status>;
                return (
                  <Tr key={app.id} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-48">
                      <div className="break-all font-medium">{app.name || app.appName}</div>
                      <div className="truncate text-meta text-muted">{app.appName !== app.name && app.appName}</div>
                      <Mono className="block break-all sm:hidden">{app.version} {ports && <span className="inline-block">:{ports}</span>}</Mono>
                    </Td>
                    <Td className="hidden max-w-40 break-all sm:table-cell">
                      <Mono>{app.version || '–'}</Mono>
                    </Td>
                    <Td>
                      {app.canUpdate && <span className="mb-0.5 block whitespace-nowrap text-meta font-medium text-accent">{t('apps.canUpdate')}</span>}
                      {app.message && appTone(app.status) === 'danger' ? (
                        <details className="max-w-24 sm:max-w-48">
                          <summary className="cursor-pointer text-meta text-danger">{status}</summary>
                          <span className="break-all text-meta text-muted">{app.message}</span>
                        </details>
                      ) : (
                        status
                      )}
                    </Td>
                    <Td className="hidden whitespace-nowrap sm:table-cell">
                      <Mono className="tabular">{ports || '–'}</Mono>
                    </Td>
                    <Td className="hidden max-w-44 md:table-cell xl:max-w-72">
                      <Mono className="block truncate" title={app.path}>
                        {app.path || '–'}
                      </Mono>
                    </Td>
                    <Td className="hidden whitespace-nowrap xl:table-cell">
                      <span className="tabular text-meta text-muted">{formatDateTime(app.createdAt)}</span>
                    </Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        {app.canUpdate && (
                          <Tooltip content={t('apps.op.upgrade')}>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={busy}
                              aria-label={t('apps.op.upgrade')}
                              onClick={() => setUpgrading(app)}
                            >
                              <ArrowUpCircle />
                            </Button>
                          </Tooltip>
                        )}
                        {!app.canUpdate && app.webUI && (
                          <Tooltip content={t('apps.webUI')}>
                            <Button variant="ghost" size="icon" asChild>
                              <a href={webUiHref(app.webUI)} target="_blank" rel="noreferrer" aria-label={t('apps.webUI')}><ExternalLink /></a>
                            </Button>
                          </Tooltip>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`${app.name} · ${t('common.more')}`} disabled={op.isPending && op.variables?.app.id === app.id}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            {app.webUI && (
                              <DropdownMenuItem icon={<ExternalLink />} onSelect={() => window.open(webUiHref(app.webUI), '_blank', 'noopener')}>
                                {t('apps.webUI')}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem icon={<ArrowUpCircle />} disabled={busy || !app.canUpdate} onSelect={() => setUpgrading(app)}>
                              {t('apps.op.upgrade')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={running ? <Square /> : <Play />} disabled={busy} onSelect={() => running ? void interrupt(app, 'stop') : op.mutate({ app, operate: 'start' })}>
                              {running ? t('apps.op.stop') : t('apps.op.start')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RotateCcw />} disabled={busy} onSelect={() => void interrupt(app, 'restart')}>
                              {t('apps.op.restart')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<Hammer />} disabled={busy} onSelect={() => void interrupt(app, 'rebuild')}>
                              {t('apps.op.rebuild')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RefreshCcw />} onSelect={() => op.mutate({ app, operate: 'sync' })}>
                              {t('apps.op.sync')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger icon={<Trash2 />} disabled={busy} onSelect={() => void onUninstall(app)}>
                              {t('apps.op.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </ResourceList>
      <AppUpgradeSheet nodeId={nodeId} target={upgrading} onClose={() => setUpgrading(null)} />
    </>
  );
}
