import { Link } from 'react-router';
import { ArrowDown, ArrowUp, ExternalLink, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import {
  ENABLED_MODULES, LOAD_THRESHOLDS, formatBytes, formatPercent, formatRate, formatUptime, t,
  type FleetNodeEntry, type NodeHeartbeat,
} from '@ai1panel/shared';
import { cn, relativeTime } from '@/lib/utils';
import { panelEntranceUrl, statusTone } from '@/components/layout/node-shell';
import { ModuleIcon } from '@/components/ops/module-icon';
import { loadTone, MetricBar, Mono, Sparkline, Spinner, Status } from '@/components/ops/primitives';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Td, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';

const quick = ENABLED_MODULES.filter((m) => m.quickEntry && m.id !== 'overview');

function healthLabel({ status, metrics, latencyMs }: NodeHeartbeat) {
  if (status !== 'degraded') return t(`fleet.status.${status}`);
  const issues = [
    (metrics?.cpuPercent ?? 0) >= LOAD_THRESHOLDS.danger && t('fleet.cpu'),
    (metrics?.memPercent ?? 0) >= LOAD_THRESHOLDS.danger && t('fleet.memory'),
    (metrics?.diskPercent ?? 0) >= LOAD_THRESHOLDS.danger && t('fleet.disk'),
    (latencyMs ?? 0) >= LOAD_THRESHOLDS.slowLatencyMs && t('fleet.latency'),
  ].filter(Boolean);
  return issues.length ? t('fleet.high', { items: issues.join('、') }) : t('fleet.status.degraded');
}

function Resource({ label, value, bytes, series }: { label: string; value: number; bytes?: number; series?: number[] }) {
  const tone = loadTone(value);
  return (
    <Td className="col-span-2 min-w-0">
      <div className="tabular flex items-center justify-between gap-1">
        <span className="text-meta text-muted lg:hidden">{label}</span>
        <span className={cn('font-medium', tone === 'danger' && 'text-danger', tone === 'warn' && 'text-warn')}>{formatPercent(value)}</span>
        {bytes !== undefined && <span className="hidden truncate text-meta text-muted min-[1380px]:block" title={formatBytes(bytes)}>{formatBytes(bytes)}</span>}
      </div>
      <div className="flex h-4 items-center" aria-hidden>
        {series && series.length > 1 ? <Sparkline values={series} height={16} max={100} tone={tone} /> : <MetricBar value={value} />}
      </div>
    </Td>
  );
}

interface RowProps {
  entry: FleetNodeEntry;
  group: string;
  refreshing: boolean;
  onRefresh: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

export function NodeRow({ entry: { node, heartbeat: hb }, group, refreshing, onRefresh, onEdit, onRemove }: RowProps) {
  // The poller retains the last successful sample after a failed probe.
  const m = hb.status === 'online' || hb.status === 'degraded' ? hb.metrics : null;
  const host = node.url.replace(/^https?:\/\//, '');
  const system = hb.info?.os;
  const tags = [hb.info?.kernelArch, ...node.tags].filter(Boolean).join(' · ');
  const target = `${node.name} · ${host}`;

  return (
    <Tr className="hover:bg-subtle/50 max-lg:grid max-lg:grid-cols-6 max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1.5 max-lg:px-4 max-lg:py-3 max-lg:[&>td]:h-auto max-lg:[&>td]:p-0! lg:[&>td]:h-[60px]">
      <Td className="col-span-4 min-w-0">
        <Link to={`/nodes/${node.id}/overview`} className="block rounded hover:text-accent" title={target}>
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{node.name}</span>
            <span className="max-w-[46%] shrink-0 truncate rounded bg-subtle px-1.5 text-meta text-muted" title={group}>{group}</span>
          </div>
          <Mono className="block truncate" title={node.url}>{host}</Mono>
        </Link>
      </Td>
      <Td className="col-span-6 col-start-1 row-start-2 hidden min-w-0 text-meta text-muted max-lg:flex max-lg:gap-2 xl:table-cell">
        <span className="block truncate" title={system}>{system}</span>
        <span className="block truncate" title={tags}>{tags}</span>
      </Td>
      <Td className="col-span-2 col-start-5 row-start-1 min-w-0 max-lg:text-right">
        <Status tone={statusTone(hb.status)} className="max-w-full [&>span:first-child]:shrink-0">
          <span className="min-w-0 whitespace-normal">{healthLabel(hb)}</span>
        </Status>
        <span className="tabular block text-meta text-muted" title={hb.checkedAt ?? undefined}>
          {hb.checkedAt ? relativeTime(hb.checkedAt, t) : t('fleet.never')}
        </span>
      </Td>
      {m ? (
        <>
          <Resource label={t('fleet.cpu')} value={m.cpuPercent} series={hb.history.map((sample) => sample.cpu)} />
          <Resource label={t('fleet.memory')} value={m.memPercent} bytes={m.memUsed} />
          <Resource label={t('fleet.disk')} value={m.diskPercent} bytes={m.diskUsed} />
          <Td className="tabular col-span-4 text-meta text-muted max-lg:flex max-lg:flex-wrap max-lg:gap-x-2">
            <span className="flex items-center gap-1"><ArrowDown className="size-3" aria-label={t('fleet.incoming')} />{formatRate(m.netRxRate)}</span>
            <span className="flex items-center gap-1"><ArrowUp className="size-3" aria-label={t('fleet.outgoing')} />{formatRate(m.netTxRate)}</span>
          </Td>
          <Td className="tabular col-span-2 text-meta text-muted max-lg:text-right">
            <span className={cn('block', (hb.latencyMs ?? 0) >= LOAD_THRESHOLDS.slowLatencyMs && 'font-medium text-warn')}>
              {hb.latencyMs !== null && `${hb.latencyMs} ms`}
            </span>
            {formatUptime(m.uptime)}
          </Td>
        </>
      ) : (
        <Td colSpan={5} className="col-span-6 min-w-0 text-meta">
          {hb.status === 'offline' ? (
            <div className="flex items-center gap-2 text-danger">
              <span className="line-clamp-2 break-all" title={hb.error ?? undefined}>{hb.error || t('fleet.offlineHint')}</span>
              <Button size="sm" aria-label={`${target} ${t('common.retry')}`} onClick={onRefresh} disabled={refreshing}>{refreshing ? <Spinner /> : <RefreshCw />} {t('common.retry')}</Button>
            </div>
          ) : <span className="text-muted">{t('fleet.noMetrics')}</span>}
        </Td>
      )}
      <Td className="col-span-6">
        <div className="flex items-center justify-end gap-1 max-lg:justify-between max-lg:border-t max-lg:border-line max-lg:pt-1">
          {quick.map((mod) => (
            <Tooltip key={mod.id} content={t(mod.labelKey)}>
              <Link
                to={`/nodes/${node.id}/${mod.id}`}
                aria-label={`${target} ${t(mod.labelKey)}`}
                className="flex size-8 items-center justify-center rounded-md text-muted transition-ui hover:bg-subtle hover:text-fg max-lg:h-10 max-lg:flex-1 max-lg:gap-1"
              >
                <ModuleIcon name={mod.icon} className="size-4" />
                <span className="text-meta lg:hidden">{t(mod.labelKey)}</span>
              </Link>
            </Tooltip>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`${target} ${t('common.more')}`}>
                {refreshing ? <Spinner /> : <MoreHorizontal />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem icon={<RefreshCw />} disabled={refreshing} onSelect={onRefresh}>{t('common.refresh')}</DropdownMenuItem>
              <DropdownMenuItem icon={<ExternalLink />} onSelect={() => window.open(panelEntranceUrl(node.url, node.panelEntrance), '_blank', 'noopener')}>
                {t('fleet.openPanel')}
              </DropdownMenuItem>
              <DropdownMenuItem icon={<Pencil />} onSelect={onEdit}>{t('fleet.editServer')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={<Trash2 />} danger onSelect={onRemove}>{t('fleet.removeAction')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Td>
    </Tr>
  );
}
