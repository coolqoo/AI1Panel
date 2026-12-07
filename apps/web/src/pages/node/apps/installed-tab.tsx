import { useEffect, useState } from 'react';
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
import { EmptyState, ErrorState, LoadingRows, Mono, Pagination, Panel, SearchInput, Spinner, Status } from '@/components/ops/primitives';
import { appTone, isTransient, useDebounced } from './shared';
import { AppUpgradeSheet } from './upgrade-sheet';

const PAGE_SIZE = 20;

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
  const [search, setSearch] = useState('');
  const name = useDebounced(search.trim());
  const [filter, setFilter] = useState<'all' | 'updatable'>('all');
  const [page, setPage] = useState(1);
  const [upgrading, setUpgrading] = useState<OpAppInstalled | null>(null);

  useEffect(() => setPage(1), [name, filter]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'apps', 'installed', { page, name, update: filter === 'updatable' }),
    queryFn: () =>
      nodeApi<{ items: OpAppInstalled[]; total: number }>(nodeId, 'apps/installed', {
        page,
        pageSize: PAGE_SIZE,
        name,
        update: filter === 'updatable',
      }),
    placeholderData: (prev) => prev,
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

  const items = q.data?.items ?? [];

  return (
    <Panel
      actions={
        <div className="flex w-full flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder={t('apps.searchPlaceholder')} />
          <Segmented
            value={filter}
            onChange={setFilter}
            aria-label={t('apps.tabs.installed')}
            options={[
              { value: 'all', label: t('apps.filterAll') },
              { value: 'updatable', label: t('apps.filterUpdatable') },
            ]}
          />
          <Button variant="secondary" size="sm" disabled={syncStore.isPending} onClick={() => syncStore.mutate()}>
            {syncStore.isPending ? <Spinner /> : <RefreshCcw />}
            {t('apps.syncStore')}
          </Button>
        </div>
      }
    >
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <LoadingRows />
      ) : items.length === 0 ? (
        name || filter === 'updatable' ? <EmptyState title={t('apps.noMatch')} /> : <EmptyState title={t('apps.empty')} body={t('apps.emptyBody')} />
      ) : (
        <>
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th>{t('apps.version')}</Th>
                <Th>{t('common.status')}</Th>
                <Th>{t('apps.port')}</Th>
                <Th className="hidden md:table-cell">{t('apps.installedPath')}</Th>
                <Th className="hidden lg:table-cell">{t('common.createdAt')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((app) => {
                const running = app.status === 'Running';
                const busy = isTransient(app.status) || (op.isPending && op.variables?.app.id === app.id);
                const status = <Status tone={appTone(app.status)}>{statusLabel(app.status)}</Status>;
                return (
                  <Tr key={app.id} className="hover:bg-subtle/50">
                    <Td className="max-w-[16rem]">
                      <div className="truncate font-medium">{app.appName || app.name}</div>
                      {app.name && app.name !== app.appName && <div className="truncate text-meta text-muted">{app.name}</div>}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Mono>{app.version || '–'}</Mono>
                      {app.canUpdate && (
                        <div>
                          <Status tone="warn">{t('apps.canUpdate')}</Status>
                        </div>
                      )}
                    </Td>
                    <Td>
                      {app.message && appTone(app.status) === 'danger' ? (
                        <Tooltip content={app.message}>
                          <span className="inline-flex cursor-help">{status}</span>
                        </Tooltip>
                      ) : (
                        status
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Mono className="tabular">{app.httpPort > 0 ? app.httpPort : '–'}</Mono>
                    </Td>
                    <Td className="hidden max-w-[18rem] md:table-cell">
                      <Mono className="block truncate" title={app.path}>
                        {app.path || '–'}
                      </Mono>
                    </Td>
                    <Td className="hidden whitespace-nowrap lg:table-cell">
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
                        <Tooltip content={running ? t('apps.op.stop') : t('apps.op.start')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label={running ? t('apps.op.stop') : t('apps.op.start')}
                            onClick={() => op.mutate({ app, operate: running ? 'stop' : 'start' })}
                          >
                            {running ? <Square /> : <Play />}
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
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
                            <DropdownMenuItem icon={<RotateCcw />} disabled={busy} onSelect={() => op.mutate({ app, operate: 'restart' })}>
                              {t('apps.op.restart')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<Hammer />} disabled={busy} onSelect={() => op.mutate({ app, operate: 'rebuild' })}>
                              {t('apps.op.rebuild')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RefreshCcw />} onSelect={() => op.mutate({ app, operate: 'sync' })}>
                              {t('apps.op.sync')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger icon={<Trash2 />} onSelect={() => void onUninstall(app)}>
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
          <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
        </>
      )}
      <AppUpgradeSheet nodeId={nodeId} target={upgrading} onClose={() => setUpgrading(null)} />
    </Panel>
  );
}
