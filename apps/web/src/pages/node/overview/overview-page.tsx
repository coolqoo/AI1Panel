import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Power, RotateCcw } from 'lucide-react';
import {
  formatBytes,
  formatPercent,
  formatRate,
  formatUptime,
  t,
  type OpDashboardBase,
  type OpDashboardCurrent,
  type OpProcess,
} from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Segmented } from '@/components/ui/segmented';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { ErrorState, loadTone, MetricBar, Mono, PageHeader, Panel, Sparkline } from '@/components/ops/primitives';
import { Skeleton } from '@/components/ui/skeleton';

const POLL_MS = 3_000;
const WINDOW = 60;

interface Sample {
  t: number;
  cpu: number;
  mem: number;
  load: number;
  rx: number;
  tx: number;
}

function sampleTimeMs(shotTime: string | undefined, fallback: number): number {
  if (shotTime) {
    const parsed = Date.parse(shotTime);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

/** Polls /current and derives rates + a rolling 3-minute history client-side. */
function useRealtime(nodeId: number) {
  const [history, setHistory] = useState<Sample[]>([]);
  const last = useRef<{ t: number; sent: number; recv: number } | null>(null);
  const q = useQuery({
    queryKey: qk.node(nodeId, 'overview', 'current'),
    queryFn: () => nodeApi<OpDashboardCurrent>(nodeId, 'overview/current'),
    refetchInterval: POLL_MS,
  });

  useEffect(() => {
    const cur = q.data;
    if (!cur) return;
    const now = Date.now();
    const t = sampleTimeMs(cur.shotTime, now);
    if (last.current?.t === t) return;
    const recv = cur.netBytesRecv ?? 0;
    const sent = cur.netBytesSent ?? 0;
    let rx = 0;
    let tx = 0;
    if (last.current && t > last.current.t) {
      const dt = (t - last.current.t) / 1000;
      rx = Math.max(0, (recv - last.current.recv) / dt);
      tx = Math.max(0, (sent - last.current.sent) / dt);
    }
    last.current = { t, sent, recv };
    setHistory((h) => [...h, { t: now, cpu: cur.cpuUsedPercent, mem: cur.memoryUsedPercent, load: cur.loadUsagePercent, rx, tx }].slice(-WINDOW));
  }, [q.data, q.dataUpdatedAt]);

  return { current: q.data, history, error: q.error, refetch: q.refetch, isLoading: q.isLoading };
}

function Gauge({
  label,
  value,
  sub,
  percent,
  series,
  max,
}: {
  label: string;
  value: string;
  sub: string;
  percent?: number;
  series: number[];
  max?: number;
}) {
  const tone = percent === undefined ? 'accent' : loadTone(percent);
  return (
    <div className="flex min-w-0 flex-col gap-2 bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-body text-muted">{label}</span>
        <span className={cn('tabular text-title font-semibold', tone === 'danger' && 'text-danger', tone === 'warn' && 'text-warn')}>{value}</span>
      </div>
      <Sparkline values={series} max={max} tone={tone} height={44} />
      {percent !== undefined && <MetricBar value={percent} />}
      <span className="tabular truncate text-meta text-muted">{sub}</span>
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-3 px-4 py-2.5">
      <dt className="text-body text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-body">{children}</dd>
    </div>
  );
}

function TopProcesses({ nodeId }: { nodeId: number }) {
  const [by, setBy] = useState<'cpu' | 'mem'>('cpu');
  const q = useQuery({
    queryKey: qk.node(nodeId, 'overview', 'top', by),
    queryFn: () => nodeApi<OpProcess[]>(nodeId, `overview/top/${by}`),
    refetchInterval: 10_000,
  });
  return (
    <Panel
      title={by === 'cpu' ? t('overview.topCpu') : t('overview.topMem')}
      actions={
        <Segmented
          size="sm"
          value={by}
          onChange={setBy}
          options={[
            { value: 'cpu', label: 'CPU' },
            { value: 'mem', label: t('overview.memory') },
          ]}
        />
      }
    >
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Table>
          <THead>
            <Tr>
              <Th>{t('overview.process')}</Th>
              <Th>{t('overview.pid')}</Th>
              <Th>{t('overview.user')}</Th>
              <Th className="text-right">{by === 'cpu' ? 'CPU' : t('overview.memory')}</Th>
            </Tr>
          </THead>
          <TBody>
            {(q.data ?? []).slice(0, 8).map((p) => (
              <Tr key={`${p.pid}-${p.name}`}>
                <Td className="max-w-[220px] truncate font-medium" title={p.cmd}>
                  {p.name}
                </Td>
                <Td>
                  <Mono>{p.pid}</Mono>
                </Td>
                <Td className="text-muted">{p.user || '–'}</Td>
                <Td className="tabular text-right">
                  {formatPercent(p.percent, 1)}
                  {by === 'mem' && p.memory > 0 && <span className="text-muted"> · {formatBytes(p.memory)}</span>}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );
}

export default function OverviewPage() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const base = useQuery({ queryKey: qk.node(nodeId, 'overview', 'base'), queryFn: () => nodeApi<OpDashboardBase>(nodeId, 'overview/base'), staleTime: 60_000 });
  const rt = useRealtime(nodeId);
  const restart = useAction((target: 'panel' | 'system') => nodeApi(nodeId, `overview/restart/${target}`, {}), { success: t('overview.restartSent') });

  const b = base.data;
  const cur = rt.current ?? b?.currentInfo;
  const lastSample = rt.history.at(-1);
  const netMax = Math.max(1, ...rt.history.map((s) => Math.max(s.rx, s.tx)));

  const askRestart = async (target: 'panel' | 'system') => {
    const ok = await confirm({
      title: target === 'panel' ? t('overview.restartPanel') : t('overview.restartSystem'),
      body: target === 'panel' ? t('overview.restartConfirmPanel') : t('overview.restartConfirmSystem'),
      danger: true,
      confirmText: t('common.restart'),
    });
    if (ok) restart.mutate(target);
  };

  if (base.error && !cur) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={t('overview.title')} />
        <Panel>
          <ErrorState error={base.error} onRetry={() => void base.refetch()} />
        </Panel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('overview.title')}
        description={b ? [b.hostname, b.prettyDistro || `${b.platform} ${b.platformVersion}`, b.ipV4Addr].filter(Boolean).join(' · ') : <Skeleton className="h-4 w-64" />}
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <Power /> {t('common.restart')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem icon={<RotateCcw />} onSelect={() => void askRestart('panel')}>
                {t('overview.restartPanel')}
              </DropdownMenuItem>
              <DropdownMenuItem icon={<Power />} danger onSelect={() => void askRestart('system')}>
                {t('overview.restartSystem')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <section aria-label={t('overview.realtime')} className="overflow-hidden rounded-lg border border-line">
        <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
          <h2 className="text-body font-semibold">{t('overview.realtime')}</h2>
          <span className="text-meta text-muted">{t('overview.realtimeHint')}</span>
        </div>
        {!cur ? (
          <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="bg-surface p-4">
                <Skeleton className="h-24 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 xl:grid-cols-4">
            <Gauge
              label={t('overview.cpu')}
              value={formatPercent(cur.cpuUsedPercent, 1)}
              percent={cur.cpuUsedPercent}
              series={rt.history.map((s) => s.cpu)}
              max={100}
              sub={`${(cur.cpuUsed ?? 0).toFixed(2)} / ${cur.cpuTotal} ${b ? `· ${b.cpuCores}C${b.cpuLogicalCores}T` : ''}`}
            />
            <Gauge
              label={t('overview.memory')}
              value={formatPercent(cur.memoryUsedPercent, 1)}
              percent={cur.memoryUsedPercent}
              series={rt.history.map((s) => s.mem)}
              max={100}
              sub={`${formatBytes(cur.memoryUsed)} / ${formatBytes(cur.memoryTotal)} · ${t('overview.swap')} ${formatPercent(cur.swapMemoryUsedPercent)}`}
            />
            <Gauge
              label={t('overview.load')}
              value={cur.load1.toFixed(2)}
              percent={Math.min(100, cur.loadUsagePercent)}
              series={rt.history.map((s) => s.load)}
              max={100}
              sub={`${cur.load1.toFixed(2)} / ${cur.load5.toFixed(2)} / ${cur.load15.toFixed(2)} · ${t('overview.loadDetail')}`}
            />
            <div className="flex min-w-0 flex-col gap-2 bg-surface p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-body text-muted">{t('overview.network')}</span>
                <span className="tabular flex items-center gap-2 text-body font-semibold">
                  <span className="flex items-center gap-0.5">
                    <ArrowDown className="size-3.5 text-accent" />
                    {formatRate(lastSample?.rx ?? 0)}
                  </span>
                </span>
              </div>
              <div className="relative">
                <Sparkline values={rt.history.map((s) => s.rx)} tone="accent" height={44} max={netMax} />
                <Sparkline values={rt.history.map((s) => s.tx)} tone="ok" height={44} className="absolute inset-0" max={netMax} />
              </div>
              <span className="tabular flex items-center gap-3 truncate text-meta text-muted">
                <span className="flex items-center gap-0.5">
                  <ArrowUp className="size-3 text-ok" />
                  {t('overview.upload')} {formatRate(lastSample?.tx ?? 0)}
                </span>
                <span>
                  {t('overview.uptime')} {formatUptime(cur.uptime)}
                </span>
              </span>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Panel title={t('overview.system')}>
          {b ? (
            <dl className="divide-y divide-line">
              <InfoRow label={t('overview.hostname')}>{b.hostname}</InfoRow>
              <InfoRow label={t('overview.os')}>{b.prettyDistro || `${b.platform} ${b.platformVersion}`}</InfoRow>
              <InfoRow label={t('overview.kernel')}>
                <Mono className="text-fg">{b.kernelVersion}</Mono> <span className="text-muted">· {b.kernelArch}</span>
              </InfoRow>
              <InfoRow label={t('overview.cpuModel')}>
                {b.cpuModelName} <span className="text-muted">· {t('overview.cores', { cores: b.cpuCores, threads: b.cpuLogicalCores })}</span>
              </InfoRow>
              <InfoRow label={t('overview.ip')}>
                <Mono className="text-fg">{b.ipV4Addr || '–'}</Mono>
              </InfoRow>
              <InfoRow label={t('overview.uptime')}>{formatUptime(cur?.uptime)}</InfoRow>
              <InfoRow label={t('overview.counts')}>
                <span className="tabular flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    {t('overview.websites')} <b className="font-semibold">{b.websiteNumber}</b>
                  </span>
                  <span>
                    {t('overview.apps')} <b className="font-semibold">{b.appInstalledNumber}</b>
                  </span>
                  <span>
                    {t('overview.databases')} <b className="font-semibold">{b.databaseNumber}</b>
                  </span>
                  <span>
                    {t('overview.cronjobs')} <b className="font-semibold">{b.cronjobNumber}</b>
                  </span>
                </span>
              </InfoRow>
            </dl>
          ) : (
            <div className="flex flex-col gap-3 p-4">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          )}
        </Panel>

        <Panel title={t('overview.disks')}>
          <Table>
            <THead>
              <Tr>
                <Th>{t('overview.mount')}</Th>
                <Th>{t('overview.device')}</Th>
                <Th className="w-[34%]">{t('overview.used')}</Th>
                <Th className="text-right">{t('overview.total')}</Th>
              </Tr>
            </THead>
            <TBody>
              {(cur?.diskData ?? []).map((d) => (
                <Tr key={d.path}>
                  <Td className="font-medium">
                    <Mono className="text-fg">{d.path}</Mono>
                  </Td>
                  <Td>
                    <Mono>
                      {d.device} · {d.type}
                    </Mono>
                  </Td>
                  <Td>
                    <div className="flex items-center gap-3">
                      <MetricBar value={d.usedPercent} className="flex-1" />
                      <span className="tabular w-12 text-right text-meta">{formatPercent(d.usedPercent)}</span>
                    </div>
                  </Td>
                  <Td className="tabular text-right text-meta text-muted">
                    {formatBytes(d.used)} / {formatBytes(d.total)}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Panel>
      </div>

      <TopProcesses nodeId={nodeId} />
    </div>
  );
}
