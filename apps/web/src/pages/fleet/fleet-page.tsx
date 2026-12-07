import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, FolderCog, MoreHorizontal, Pencil, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import {
  ENABLED_MODULES,
  formatBytes,
  formatPercent,
  formatRate,
  formatUptime,
  t,
  type FleetNodeEntry,
  type FleetOverview,
  type ServerNode,
} from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useFleet } from '@/lib/queries';
import { cn, relativeTime } from '@/lib/utils';
import { AppHeader } from '@/components/layout/app-header';
import { panelEntranceUrl, statusTone } from '@/components/layout/node-shell';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Segmented } from '@/components/ui/segmented';
import { Tooltip } from '@/components/ui/tooltip';
import { ModuleIcon } from '@/components/ops/module-icon';
import { EmptyState, ErrorState, loadTone, MetricBar, SearchInput, Sparkline, Spinner, Status } from '@/components/ops/primitives';
import { GroupManager } from './group-manager';
import { ServerFormSheet } from './server-form';

type Filter = 'all' | 'attention' | 'ungrouped' | `g${number}`;

function MetricRow({ label, value, detail, percent }: { label: string; value: string; detail?: string; percent: number | null | undefined }) {
  return (
    <div className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-x-3 gap-y-1">
      <span className="text-meta text-muted">{label}</span>
      <MetricBar value={percent} />
      <span className="tabular min-w-[3.25rem] text-right text-meta font-medium">
        {value}
        {detail && <span className="hidden font-normal text-muted xl:inline"> {detail}</span>}
      </span>
    </div>
  );
}

function NodeCard({ entry, groupName, onEdit, onDelete, onRefresh }: { entry: FleetNodeEntry; groupName?: string; onEdit: () => void; onDelete: () => void; onRefresh: () => void }) {
  const { node, heartbeat: hb } = entry;
  const m = hb.metrics;
  const offline = hb.status === 'offline';
  const quick = ENABLED_MODULES.filter((x) => x.quickEntry);
  const cpuHistory = hb.history.map((s) => s.cpu);
  const host = node.url.replace(/^https?:\/\//, '');

  return (
    <article className="group relative flex min-h-[248px] flex-col rounded-lg border border-line bg-surface p-4 transition-ui hover:border-line-strong focus-within:border-accent">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-body font-semibold">
            <Link to={`/nodes/${node.id}/overview`} className="outline-none after:absolute after:inset-0 after:content-['']" title={t('fleet.openWorkspace')}>
              {node.name}
            </Link>
          </h3>
          <p className="mt-0.5 truncate font-mono text-meta text-muted" title={node.url}>
            {host}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Status tone={statusTone(hb.status)} pulse={hb.status === 'online'}>
            {t(`fleet.status.${hb.status}`)}
          </Status>
          {hb.latencyMs !== null && <span className="tabular text-meta text-muted">{hb.latencyMs} ms</span>}
        </div>
      </header>

      <p className="mt-2 truncate text-meta text-muted">
        {[hb.info?.os, groupName, node.tags.join(' · ')].filter(Boolean).join(' · ') || '\u00a0'}
      </p>

      {offline ? (
        <div className="mt-4 flex-1 rounded-md bg-danger/5 px-3 py-2.5">
          <p className="line-clamp-3 break-words text-meta text-danger">{hb.error}</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col gap-2.5">
          <MetricRow label={t('fleet.cpu')} value={formatPercent(m?.cpuPercent)} percent={m?.cpuPercent} />
          <MetricRow label={t('fleet.memory')} value={formatPercent(m?.memPercent)} detail={m ? `${formatBytes(m.memUsed, 1)}` : undefined} percent={m?.memPercent} />
          <MetricRow label={t('fleet.disk')} value={formatPercent(m?.diskPercent)} percent={m?.diskPercent} />
          <div className="mt-1 flex items-end gap-3">
            <Sparkline values={cpuHistory} max={100} tone={loadTone(m?.cpuPercent) === 'accent' ? 'accent' : loadTone(m?.cpuPercent)} className="flex-1" height={26} />
            <div className="tabular flex shrink-0 flex-col items-end text-meta leading-tight text-muted">
              <span className="flex items-center gap-0.5">
                <ArrowDown className="size-3" />
                {formatRate(m?.netRxRate)}
              </span>
              <span className="flex items-center gap-0.5">
                <ArrowUp className="size-3" />
                {formatRate(m?.netTxRate)}
              </span>
            </div>
          </div>
        </div>
      )}

      <footer className="relative z-10 mt-3 flex items-center gap-0.5 border-t border-line pt-2.5">
        {quick.map((mod) => (
          <Tooltip key={mod.id} content={t(mod.labelKey)}>
            <Link
              to={`/nodes/${node.id}/${mod.id}`}
              className="flex size-8 items-center justify-center rounded-md text-muted transition-ui hover:bg-subtle hover:text-fg"
              aria-label={`${node.name} ${t(mod.labelKey)}`}
            >
              <ModuleIcon name={mod.icon} className="size-4" />
            </Link>
          </Tooltip>
        ))}
        <span className="tabular ml-auto truncate pr-1 text-meta text-muted">
          {m && !offline ? `${t('fleet.uptime')} ${formatUptime(m.uptime)}` : ''}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem icon={<RefreshCw />} onSelect={onRefresh}>
              {t('common.refresh')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<ExternalLink />} onSelect={() => window.open(panelEntranceUrl(node.url, node.panelEntrance), '_blank', 'noopener')}>
              {t('fleet.openPanel')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Pencil />} onSelect={onEdit}>
              {t('fleet.editServer')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<Trash2 />} danger onSelect={onDelete}>
              {t('fleet.deleteServer')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </footer>
    </article>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-[248px] flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <div className="h-4 w-1/3 animate-pulse rounded bg-subtle" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-subtle" />
          <div className="mt-4 h-2 w-full animate-pulse rounded bg-subtle" />
          <div className="h-2 w-full animate-pulse rounded bg-subtle" />
          <div className="h-2 w-full animate-pulse rounded bg-subtle" />
        </div>
      ))}
    </div>
  );
}

function summaryLine(o: FleetOverview) {
  const s = o.summary;
  const parts = [t('fleet.summaryOnline', { online: s.online + s.degraded, total: s.total })];
  if (s.avgCpu !== null) parts.push(`${t('fleet.summaryAvgCpu')} ${formatPercent(s.avgCpu)}`);
  if (s.memTotal > 0) parts.push(`${t('fleet.summaryMemory')} ${formatBytes(s.memUsed)} / ${formatBytes(s.memTotal)}`);
  return parts;
}

export function FleetPage() {
  const { data, error, isLoading, refetch, dataUpdatedAt } = useFleet(10_000);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ServerNode | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  const refreshAll = useAction(() => api('/api/fleet/refresh', { body: {} }), { success: false, invalidate: [qk.fleet] });
  const refreshOne = useAction((id: number) => api(`/api/fleet/nodes/${id}/refresh`, { body: {} }), { success: false, invalidate: [qk.fleet] });
  const remove = useAction((id: number) => api(`/api/servers/${id}`, { method: 'DELETE' }), { success: t('server.deleted'), invalidate: [qk.fleet] });

  const groupName = (id: number | null) => data?.groups.find((g) => g.id === id)?.name;

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.nodes.filter(({ node, heartbeat }) => {
      if (filter === 'attention' && heartbeat.status !== 'offline' && heartbeat.status !== 'degraded') return false;
      if (filter === 'ungrouped' && node.groupId !== null) return false;
      if (filter.startsWith('g') && node.groupId !== Number(filter.slice(1))) return false;
      if (!q) return true;
      return [node.name, node.url, heartbeat.info?.hostname, ...node.tags].some((v) => v?.toLowerCase().includes(q));
    });
  }, [data, filter, search]);

  const attention = data ? data.summary.offline + data.summary.degraded : 0;
  const ungrouped = data?.nodes.filter((n) => n.node.groupId === null).length ?? 0;

  const filterOptions = data
    ? [
        { value: 'all' as Filter, label: t('fleet.filterAll'), count: data.nodes.length },
        ...data.groups.map((g) => ({ value: `g${g.id}` as Filter, label: g.name, count: data.nodes.filter((n) => n.node.groupId === g.id).length })),
        ...(data.groups.length && ungrouped ? [{ value: 'ungrouped' as Filter, label: t('fleet.filterUngrouped'), count: ungrouped }] : []),
        ...(attention ? [{ value: 'attention' as Filter, label: t('fleet.filterAttention'), count: attention }] : []),
      ]
    : [];

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto flex max-w-[1560px] flex-col gap-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-display font-semibold">{t('fleet.title')}</h1>
            {data && data.nodes.length > 0 && (
              <p className="tabular mt-1 flex flex-wrap gap-x-3 text-body text-muted">
                {summaryLine(data).map((p, i) => (
                  <span key={i} className={cn(i === 0 && 'font-medium text-fg')}>
                    {p}
                  </span>
                ))}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <Tooltip content={t('fleet.refreshAll')}>
                <Button variant="ghost" size="sm" onClick={() => refreshAll.mutate()} disabled={refreshAll.isPending} aria-label={t('fleet.refreshAll')}>
                  {refreshAll.isPending ? <Spinner /> : <RefreshCw />}
                  <span className="tabular hidden text-meta sm:inline">{t('fleet.lastChecked', { time: relativeTime(new Date(dataUpdatedAt).toISOString(), t) })}</span>
                </Button>
              </Tooltip>
            )}
            <Button variant="primary" onClick={openCreate}>
              <Plus /> {t('fleet.addServer')}
            </Button>
          </div>
        </div>

        {data && data.nodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={filter} onChange={setFilter} options={filterOptions} aria-label={t('fleet.groups')} />
            <Button variant="ghost" size="sm" onClick={() => setGroupsOpen(true)}>
              <FolderCog /> {t('fleet.manageGroups')}
            </Button>
            <SearchInput value={search} onChange={setSearch} placeholder={t('fleet.searchPlaceholder')} className="sm:ml-auto" />
          </div>
        )}

        {isLoading ? (
          <SkeletonGrid />
        ) : error ? (
          <div className="rounded-lg border border-line bg-surface">
            <ErrorState error={error} onRetry={() => void refetch()} />
          </div>
        ) : !data?.nodes.length ? (
          <div className="rounded-lg border border-dashed border-line-strong bg-surface">
            <EmptyState
              icon={<Server />}
              title={t('fleet.emptyTitle')}
              body={t('fleet.emptyBody')}
              action={
                <Button variant="primary" onClick={openCreate}>
                  <Plus /> {t('fleet.addServer')}
                </Button>
              }
            />
          </div>
        ) : !filtered.length ? (
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState title={t('fleet.noMatch')} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((entry) => (
              <NodeCard
                key={entry.node.id}
                entry={entry}
                groupName={groupName(entry.node.groupId)}
                onRefresh={() => refreshOne.mutate(entry.node.id)}
                onEdit={() => {
                  setEditing(entry.node);
                  setFormOpen(true);
                }}
                onDelete={async () => {
                  const ok = await confirm({
                    title: t('common.dangerConfirmTitle'),
                    body: t('common.dangerConfirmBody', { name: entry.node.name }),
                    danger: true,
                    confirmText: t('common.delete'),
                  });
                  if (ok) remove.mutate(entry.node.id);
                }}
              />
            ))}
          </div>
        )}
      </main>
      <ServerFormSheet
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o);
          if (!o) void qc.invalidateQueries({ queryKey: qk.fleet });
        }}
        node={editing}
      />
      <GroupManager open={groupsOpen} onOpenChange={setGroupsOpen} />
    </div>
  );
}
