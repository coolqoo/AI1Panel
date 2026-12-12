import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpRight, Power, RotateCcw, ScrollText, SquareTerminal } from 'lucide-react';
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
import { EmptyState, ErrorState, LoadingRows, loadTone, MetricBar, Mono, PageHeader, Panel, Sparkline } from '@/components/ops/primitives';
import { Skeleton } from '@/components/ui/skeleton';

const POLL_MS = 3_000;
const WINDOW = 60;

interface Sample {
  t: number;
  cpu: number;
  mem: number;
  load: number;
  rx?: number;
  tx?: number;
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
    const recv = cur.netBytesRecv;
    const sent = cur.netBytesSent;
    let rx: number | undefined;
    let tx: number | undefined;
    if (last.current && t > last.current.t && recv >= last.current.recv && sent >= last.current.sent) {
      const dt = (t - last.current.t) / 1000;
      rx = (recv - last.current.recv) / dt;
      tx = (sent - last.current.sent) / dt;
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
    <div className="flex min-w-0 flex-col gap-2 bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-body text-muted">{label}</span>
        <span className={cn('tabular text-title font-semibold', tone === 'danger' && 'text-danger', tone === 'warn' && 'text-warn')}>{value}</span>
      </div>
      {series.length > 1 && <Sparkline values={series} max={max} tone={tone} height={40} />}
      {percent !== undefined && <MetricBar value={percent} />}
      <span className="tabular text-balance break-words text-meta text-muted">{sub}</span>
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-2.5">
      <dt className="text-meta text-muted">{label}</dt>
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
      {q.isLoading ? <LoadingRows rows={4} /> : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.length ? <EmptyState title={t('common.empty')} /> : (
        <Table className="[&_table]:table-fixed">
          <THead>
            <Tr>
              <Th>{t('overview.process')}</Th>
              <Th className="hidden w-20 sm:table-cell">{t('overview.pid')}</Th>
              <Th className="hidden w-24 sm:table-cell">{t('overview.user')}</Th>
              <Th className="w-28 text-right">{by === 'cpu' ? 'CPU' : t('overview.memory')}</Th>
            </Tr>
          </THead>
          <TBody>
            {(q.data ?? []).slice(0, 8).map((p) => (
              <Tr key={`${p.pid}-${p.name}`}>
                <Td className="break-all py-1 font-medium" title={p.cmd}>
                  {p.name}
                  <span className="block text-meta text-muted sm:hidden">{p.pid} · {p.user}</span>
                </Td>
                <Td className="hidden sm:table-cell">
                  <Mono>{p.pid}</Mono>
                </Td>
                <Td className="hidden break-all text-muted sm:table-cell">{p.user || '–'}</Td>
                <Td className="tabular text-right">
                  {formatPercent(p.percent, 1)}
                  {by === 'mem' && p.memory > 0 && <span className="block text-meta text-muted">{formatBytes(p.memory)}</span>}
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
  const net = rt.history.filter((s) => s.rx !== undefined && s.tx !== undefined);
  const netMax = Math.max(1, ...net.map((s) => Math.max(s.rx!, s.tx!)));

  const askRestart = async (target: 'panel' | 'system') => {
    const ok = await confirm({
      title: target === 'panel' ? t('overview.restartPanel') : t('overview.restartSystem'),
      body: target === 'panel' ? t('overview.restartConfirmPanel') : t('overview.restartConfirmSystem'),
      danger: true,
      confirmText: t('common.restart'),
    });
    if (ok) restart.mutate(target);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('overview.title')}
        description={b && [b.hostname, b.prettyDistro || b.platform, b.kernelArch, b.ipV4Addr].filter(Boolean).join(' · ')}
        actions={
          <>
            <Button size="sm" asChild><Link to="../logs"><ScrollText />{t('module.logs')}</Link></Button>
            <Button size="sm" asChild><Link to="../terminal"><SquareTerminal />{t('module.terminal')}</Link></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" disabled={restart.isPending}>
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
          </>
        }
      />

      <section aria-label={t('overview.realtime')} className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line px-4 py-3">
          <h2 className="text-body font-semibold">{t('overview.realtime')}</h2>
          <span className="text-meta text-muted">{rt.error ? t('overview.paused') : rt.current ? t('overview.realtimeHint') : t('overview.sampling')}</span>
        </div>
        {rt.error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-danger/5 px-4 py-2 text-danger">
            {cur ? t('overview.snapshot') : t('common.operationFailed')}
            <Button size="sm" onClick={() => void rt.refetch()}>{t('common.retry')}</Button>
          </div>
        )}
        {!cur ? !rt.error && (
          <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="bg-surface p-4">
                <Skeleton className="h-24 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
            <Gauge
              label={t('overview.cpu')}
              value={formatPercent(cur.cpuUsedPercent, 1)}
              percent={cur.cpuUsedPercent}
              series={rt.history.map((s) => s.cpu)}
              max={100}
              sub={`${cur.cpuUsed?.toFixed(2) ?? '–'} / ${cur.cpuTotal} ${b ? `· ${b.cpuCores}C${b.cpuLogicalCores}T` : ''}`}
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
            <div className="flex min-w-0 flex-col gap-2 bg-surface p-3 sm:p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-body text-muted">{t('overview.network')}</span>
                <span className="tabular flex items-center gap-1 font-semibold">
                  <ArrowDown className="size-4 text-accent" aria-label={t('overview.download')} />
                  {lastSample?.rx === undefined ? '–' : formatRate(lastSample.rx)}
                </span>
              </div>
              {net.length > 1 && (
                <div className="relative">
                  <Sparkline values={net.map((s) => s.rx!)} tone="accent" height={40} max={netMax} />
                  <Sparkline values={net.map((s) => s.tx!)} tone="warn" height={40} className="absolute inset-0" max={netMax} />
                </div>
              )}
              <div className="tabular mt-auto flex flex-wrap items-center gap-x-2 text-meta text-muted">
                <span className="flex items-center gap-1">
                  <ArrowUp className="size-3.5 text-warn" aria-label={t('overview.upload')} />
                  {lastSample?.tx === undefined ? t('overview.sampling') : formatRate(lastSample.tx)}
                </span>
                <span>{t('overview.uptime')} {formatUptime(cur.uptime)}</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {base.error && <Panel><ErrorState error={base.error} onRetry={() => void base.refetch()} /></Panel>}
      {b && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
          {[
            { key: 'websites', count: b.websiteNumber },
            { key: 'apps', count: b.appInstalledNumber },
            { key: 'cronjobs', count: b.cronjobNumber },
            { key: 'databases', count: b.databaseNumber },
          ].map(({ key, count }) => {
            const content = <><span className="text-muted">{t(`overview.${key}`)}</span><b className="tabular text-title font-semibold">{count ?? '–'}</b></>;
            return key === 'databases' ? (
              <div key={key} className="flex items-center gap-2 bg-surface px-4 py-3">{content}</div>
            ) : (
              <Link key={key} to={`../${key}`} className="flex items-center gap-2 bg-surface px-4 py-3 text-accent hover:bg-inset">
                {content}<ArrowUpRight className="ml-auto size-4" />
              </Link>
            );
          })}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <TopProcesses nodeId={nodeId} />
        <Panel title={t('overview.disks')}>
          {!cur && rt.isLoading ? <LoadingRows rows={3} /> : !cur?.diskData?.length ? <EmptyState title={t('common.empty')} /> : (
            <dl className="divide-y divide-line">
              {cur.diskData.map((d) => (
                <div key={d.path} className="space-y-2 px-4 py-3">
                  <dt className="flex items-center justify-between gap-2">
                    <Mono className="break-all text-fg">{d.path}</Mono>
                    <span className="tabular font-semibold">{formatPercent(d.usedPercent)}</span>
                  </dt>
                  <dd>
                    <MetricBar value={d.usedPercent} />
                    <div className="tabular mt-2 flex flex-wrap justify-between gap-x-2 break-all text-meta text-muted">
                      <span>{d.device} · {d.type}</span>
                      <span>{formatBytes(d.used)} / {formatBytes(d.total)}</span>
                    </div>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </div>

      {!base.error && (
        <Panel title={t('overview.system')}>
          {b ? (
            <dl className="grid gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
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
            </dl>
          ) : <LoadingRows rows={3} />}
        </Panel>
      )}
    </div>
  );
}
