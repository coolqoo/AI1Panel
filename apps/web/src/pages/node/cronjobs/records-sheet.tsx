import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, RefreshCw } from 'lucide-react';
import { formatDateTime, t, type OpCronjob, type OpCronjobRecord, type Paged } from '@ai1panel/shared';
import { errorMessage, nodeApi } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SheetContent } from '@/components/ui/dialog';
import { LogViewer } from '@/components/ops/log-viewer';
import { EmptyState, ErrorState, LoadingRows, Spinner } from '@/components/ops/primitives';
import { RunStatus } from './run-status';

function duration(ms: number) {
  return t('cronjobs.seconds', { n: ms >= 10_000 ? Math.round(ms / 1000) : (ms / 1000).toFixed(1) });
}

/** Execution history of one cronjob. Render inside `<Dialog>`. */
export function RecordsSheet({ nodeId, job }: { nodeId: number; job: OpCronjob | null }) {
  const [picked, setPicked] = useState<number | null>(null);
  const records = useQuery({
    queryKey: qk.node(nodeId, 'cronjobs', 'records', job?.id),
    queryFn: () => nodeApi<Paged<OpCronjobRecord>>(nodeId, 'cronjobs/records', { cronjobID: job!.id, page: 1, pageSize: 30 }),
    enabled: !!job,
  });
  const items = records.data?.items ?? [];
  const selected = items.find((r) => r.id === picked) ?? items[0] ?? null;

  const log = useQuery({
    queryKey: qk.node(nodeId, 'cronjobs', 'records', 'log', selected?.id),
    queryFn: () => nodeApi<{ content: string }>(nodeId, 'cronjobs/records/log', { id: selected!.id }),
    enabled: !!selected,
  });

  const text = log.data?.content || selected?.message || '';
  const lines = text ? text.split('\n') : [];

  let body: React.ReactNode;
  if (records.error && !records.data) body = <ErrorState error={records.error} onRetry={() => void records.refetch()} />;
  else if (records.isLoading) body = <LoadingRows rows={5} />;
  else if (items.length === 0) body = <EmptyState icon={<History />} title={t('cronjobs.noRecords')} />;
  else
    body = (
      <div className="grid gap-4 lg:h-full lg:grid-cols-[260px_minmax(0,1fr)]">
        <ul className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-line lg:max-h-none">
          {items.map((r) => (
            <li key={r.id} className="border-b border-line last:border-0">
              <button
                type="button"
                aria-pressed={r.id === selected?.id}
                onClick={() => setPicked(r.id)}
                className={cn(
                  'flex w-full flex-col gap-1 px-3 py-2.5 text-left transition-ui',
                  r.id === selected?.id ? 'bg-accent-soft' : 'hover:bg-subtle',
                )}
              >
                <span className={cn('tabular text-body', r.id === selected?.id && 'font-medium')}>{formatDateTime(r.startTime)}</span>
                <span className="flex items-center justify-between gap-2">
                  <RunStatus status={r.status} />
                  <span className="tabular text-meta text-muted">{duration(r.interval)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <LogViewer
          key={selected?.id}
          className="h-[60dvh] min-h-[320px] lg:h-full"
          lines={lines}
          state={log.error ? 'error' : undefined}
          error={log.error ? errorMessage(log.error) : null}
          toolbarExtra={log.isFetching ? <Spinner className="text-white/60" /> : undefined}
        />
      </div>
    );

  return (
    <SheetContent
      width="xl"
      title={job ? t('cronjobs.recordsTitle', { name: job.name }) : t('cronjobs.records')}
      description={t('cronjobs.lastRecords', { spec: job?.spec ?? '' })}
      actions={
        <Button size="icon" variant="ghost" aria-label={t('common.refresh')} disabled={records.isFetching || log.isFetching}
          onClick={() => { void records.refetch(); if (selected) void log.refetch(); }}>
          {records.isFetching || log.isFetching ? <Spinner /> : <RefreshCw />}
        </Button>
      }
      bodyClassName="flex flex-col"
    >
      <div className="min-h-0 flex-1">{body}</div>
    </SheetContent>
  );
}
