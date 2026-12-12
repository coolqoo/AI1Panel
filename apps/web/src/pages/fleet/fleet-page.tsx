import { useState } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FolderCog, FunnelX, Plus, RefreshCw, Server } from 'lucide-react';
import { formatBytes, formatPercent, t, type FleetNodeEntry, type NodeStatus, type ServerNode } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useFleet } from '@/lib/queries';
import { AppHeader } from '@/components/layout/app-header';
import { statusTone } from '@/components/layout/node-shell';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Table, TBody, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Panel, SearchInput, Spinner, Status } from '@/components/ops/primitives';
import { GroupManager } from './group-manager';
import { NodeRow } from './node-row';
import { ServerFormSheet } from './server-form';

type Health = 'all' | 'attention' | NodeStatus;
const defaults = { health: 'all' as Health, group: 'all', search: '' };
const states: NodeStatus[] = ['online', 'degraded', 'offline', 'unknown'];

// Preserve a triage session across module changes and back navigation. No host search in URLs or storage.
export function FleetScope() {
  const state = useState(defaults);
  return <Outlet context={state} />;
}

function matches({ heartbeat: { status } }: FleetNodeEntry, health: Health) {
  if (health === 'attention') return status === 'offline' || status === 'degraded';
  return health === 'all' || status === health;
}

export function FleetPage() {
  const { data, error, isLoading, refetch } = useFleet(10_000);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [filters, setFilters] = useOutletContext<[typeof defaults, (v: typeof defaults) => void]>();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ServerNode | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  const refreshAll = useAction(() => api('/api/fleet/refresh', { body: {} }), { success: false, invalidate: [qk.fleet] });
  const refreshOne = useAction((id: number) => api(`/api/fleet/nodes/${id}/refresh`, { body: {} }), { success: false, invalidate: [qk.fleet] });
  const remove = useAction((id: number) => api(`/api/servers/${id}`, { method: 'DELETE' }), { success: t('server.deleted'), invalidate: [qk.fleet] });

  const edit = (node: ServerNode | null) => {
    setEditing(node);
    setFormOpen(true);
  };
  const onRemove = async (node: ServerNode) => {
    const ok = await confirm({
      title: t('fleet.removeTitle'),
      body: (
        <span className="block break-all">
          <strong className="font-semibold text-fg">{node.name}</strong>
          <Mono className="mb-3 block">{node.url}</Mono>
          {t('fleet.removeHint')}
        </span>
      ),
      danger: true,
      confirmText: t('fleet.removeAction'),
    });
    if (ok) remove.mutate(node.id);
  };

  const groups = new Map(data?.groups.map((g) => [String(g.id), g.name]));
  const group = groups.has(filters.group) || filters.group === 'ungrouped' ? filters.group : 'all';
  const words = filters.search.toLowerCase().trim().split(/\s+/);
  const scoped = (data?.nodes ?? []).filter(({ node, heartbeat: { info } }) => {
    const key = String(node.groupId ?? 'ungrouped');
    if (group !== 'all' && key !== group) return false;
    const text = [node.name, node.url, groups.get(key), info?.hostname, info?.os, info?.kernelArch, ...node.tags].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
  // Keep the registry order across heartbeats. All health counts reflect the same search and group.
  const rows = scoped.filter((entry) => matches(entry, filters.health));
  const count = (health: Health) => scoped.filter((entry) => matches(entry, health)).length;
  const active = filters.health !== 'all' || group !== 'all' || !!filters.search;
  const reset = () => setFilters(defaults);
  const hasNodes = !!data?.nodes.length;

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto flex max-w-[1560px] flex-col gap-4 px-4 py-5 sm:px-6">
        <PageHeader
          title={<>{t('fleet.title')} {hasNodes && <span className="tabular ml-1 text-body font-medium text-muted">{t('fleet.total', { count: data.nodes.length })}</span>}</>}
          description={hasNodes && (
            <div className="tabular hidden items-center gap-4 text-meta sm:flex">
              {data.summary.avgCpu !== null && <span>{t('fleet.summaryAvgCpu')} {formatPercent(data.summary.avgCpu)}</span>}
              {data.summary.memTotal > 0 && <span>{t('fleet.summaryMemory')} {formatBytes(data.summary.memUsed)} / {formatBytes(data.summary.memTotal)}</span>}
              <span>{t('fleet.interval', { seconds: data.pollIntervalMs / 1000 })}</span>
            </div>
          )}
          actions={hasNodes && (
            <>
              <Button variant="ghost" size="sm" aria-label={t('fleet.manageGroups')} onClick={() => setGroupsOpen(true)}>
                <FolderCog /> <span className="hidden sm:inline">{t('fleet.manageGroups')}</span>
              </Button>
              <Button aria-label={t('fleet.refreshAll')} onClick={() => refreshAll.mutate()} disabled={refreshAll.isPending}>
                {refreshAll.isPending ? <Spinner /> : <RefreshCw />} <span className="hidden sm:inline">{t('fleet.refreshAll')}</span>
              </Button>
              <Button variant="primary" onClick={() => edit(null)}>
                <Plus /> {t('fleet.addServer')}
              </Button>
            </>
          )}
        />
        {error && hasNodes && (
          <div role="alert" className="flex items-center gap-2 text-warn">
            <AlertTriangle className="size-4 shrink-0" /> {t('fleet.refreshFailed')}
            <Button size="sm" onClick={() => void refetch()}>{t('common.retry')}</Button>
          </div>
        )}
        {isLoading ? (
          <Panel><LoadingRows /></Panel>
        ) : error && !hasNodes ? (
          <Panel><ErrorState error={error} onRetry={() => void refetch()} /></Panel>
        ) : !hasNodes ? (
          <Panel className="border-dashed border-line-strong">
            <EmptyState icon={<Server />} title={t('fleet.emptyTitle')} body={t('fleet.emptyBody')}
              action={<Button variant="primary" onClick={() => edit(null)}><Plus /> {t('fleet.addServer')}</Button>}
            />
          </Panel>
        ) : (
          <Panel>
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <Segmented<Health>
                value={filters.health}
                onChange={(health) => setFilters({ ...filters, health })}
                options={[
                  { value: 'all', label: t('fleet.filterAll'), count: scoped.length },
                  { value: 'attention', label: <span title={t('fleet.filterAttentionHint')}>{t('fleet.filterAttention')}</span>, count: count('attention') },
                  ...states.map((value) => ({
                    value, label: <Status tone={statusTone(value)}>{t(`fleet.status.${value}`)}</Status>, count: count(value),
                  })),
                ]}
                className="max-sm:grid max-sm:w-full max-sm:grid-cols-3 max-sm:[&>button]:justify-center max-sm:[&>button]:px-1"
                aria-label={t('common.status')}
              />
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:ml-auto sm:flex-none">
                <Select
                  aria-label={t('fleet.groups')}
                  value={group}
                  onValueChange={(group) => setFilters({ ...filters, group })}
                  options={[
                    { value: 'all', label: t('fleet.filterGroups') },
                    ...Array.from(groups, ([value, name]) => ({ value, label: <span className="block max-w-56 truncate" title={name}>{name}</span> })),
                    { value: 'ungrouped', label: t('fleet.filterUngrouped') },
                  ]}
                  className="h-8 w-24 shrink-0 max-sm:gap-1 max-sm:px-2 sm:w-36 [&>span:first-child]:truncate"
                />
                <label className="min-w-0 flex-1" title={t('fleet.searchPlaceholder')}>
                  <span className="sr-only">{t('fleet.searchPlaceholder')}</span>
                  <SearchInput value={filters.search} onChange={(search) => setFilters({ ...filters, search })} placeholder={t('fleet.searchShort')} />
                </label>
                <Tooltip content={t('fleet.filterReset')}>
                  <Button size="icon" variant="ghost" aria-label={t('fleet.filterReset')} disabled={!active} onClick={reset}><FunnelX /></Button>
                </Tooltip>
              </div>
            </div>
            {!rows.length ? (
              <EmptyState title={t('fleet.noMatch')} action={<Button onClick={reset}>{t('fleet.filterReset')}</Button>} />
            ) : (
              <Table className="lg:[&_table]:table-fixed max-lg:[&_table]:block max-lg:[&_thead]:sr-only max-lg:[&_tbody]:grid md:max-lg:[&_tbody]:grid-cols-2 md:max-lg:[&_tr:nth-child(odd)]:border-r">
                <THead>
                  <Tr className="bg-canvas/60">
                    <Th className="w-1/5">{t('fleet.title')} / {t('fleet.groups')}</Th>
                    <Th className="hidden w-[13%] xl:table-cell">{t('fleet.system')}</Th>
                    <Th className="w-32">{t('common.status')} / {t('fleet.checked')}</Th>
                    <Th>{t('fleet.cpu')}</Th>
                    <Th>{t('fleet.memory')}</Th>
                    <Th>{t('fleet.disk')}</Th>
                    <Th className="w-32">{t('fleet.network')}</Th>
                    <Th className="w-32">{t('fleet.latency')} / {t('fleet.uptime')}</Th>
                    <Th className="w-[202px] text-right">{t('fleet.shortcuts')}</Th>
                  </Tr>
                </THead>
                <TBody>
                  {rows.map((entry) => (
                    <NodeRow
                      key={entry.node.id}
                      entry={entry}
                      group={groups.get(String(entry.node.groupId)) ?? t('fleet.filterUngrouped')}
                      refreshing={refreshOne.isPending && refreshOne.variables === entry.node.id}
                      onRefresh={() => refreshOne.mutate(entry.node.id)}
                      onEdit={() => edit(entry.node)}
                      onRemove={() => void onRemove(entry.node)}
                    />
                  ))}
                </TBody>
              </Table>
            )}
          </Panel>
        )}
      </main>
      {formOpen && (
        <ServerFormSheet
          open
          onOpenChange={(o) => {
            setFormOpen(o);
            if (!o) void qc.invalidateQueries({ queryKey: qk.fleet });
          }}
          node={editing}
        />
      )}
      {groupsOpen && <GroupManager open onOpenChange={setGroupsOpen} />}
    </div>
  );
}
