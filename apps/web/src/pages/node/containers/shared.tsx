import { useEffect, useState, type ReactNode } from 'react';
import { t } from '@ai1panel/shared';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { LogViewer, useLogStream } from '@/components/ops/log-viewer';
import { EmptyState, ErrorState, LoadingRows, Pagination } from '@/components/ops/primitives';
import { nodeUrl } from '@/lib/api';

export const PAGE_SIZE = 20;

export interface Paged<T> {
  items: T[];
  total: number;
}

/** Returns `value` after it has been stable for `delay` ms. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return v;
}

/** Loading / error / empty switch around a table body plus pagination. */
export function TableShell<T>({
  query,
  empty,
  filtered,
  page,
  onPage,
  children,
}: {
  query: { data?: Paged<T>; error: unknown; isLoading: boolean; refetch: () => unknown };
  empty: string;
  filtered?: boolean;
  page: number;
  onPage: (p: number) => void;
  children: (items: T[]) => ReactNode;
}) {
  if (query.error && !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.isLoading || !query.data) return <LoadingRows />;
  if (query.data.items.length === 0) return <EmptyState title={empty} body={filtered ? t('containers.emptyFiltered') : undefined} />;
  return (
    <>
      {children(query.data.items)}
      <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={onPage} />
    </>
  );
}

export type LogTarget = { kind: 'container' | 'compose'; value: string; label: string };

const TAILS = ['100', '200', '500', '1000'];

function LogsBody({ nodeId, target }: { nodeId: number; target: LogTarget }) {
  const [tail, setTail] = useState('200');
  const [follow, setFollow] = useState(true);
  const [ts, setTs] = useState(false);
  const url = nodeUrl(
    nodeId,
    `containers/logs?${target.kind}=${encodeURIComponent(target.value)}&tail=${tail}&follow=${follow}&timestamps=${ts}`,
  );
  const stream = useLogStream(url);
  const switchLabel = 'flex items-center gap-1.5 text-meta text-white/70';
  return (
    <LogViewer
      lines={stream.lines}
      state={stream.state}
      error={stream.error}
      onClear={stream.clear}
      className="flex-1 rounded-none border-0"
      toolbarExtra={
        <>
          <Select
            value={tail}
            onValueChange={setTail}
            aria-label={t('containers.logsTail')}
            className="h-7 w-24 border-white/10 bg-white/5 text-meta text-[var(--terminal-fg)]"
            options={TAILS.map((v) => ({ value: v, label: v }))}
          />
          <label className={switchLabel}>
            <Switch checked={follow} onCheckedChange={setFollow} />
            {t('containers.logsFollow')}
          </label>
          <label className={switchLabel}>
            <Switch checked={ts} onCheckedChange={setTs} />
            {t('containers.logsTimestamps')}
          </label>
        </>
      }
    />
  );
}

/** Right drawer streaming container or compose logs. */
export function LogsSheet({ nodeId, target, onClose }: { nodeId: number; target: LogTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      {target && (
        <SheetContent width="xl" title={t('containers.logsTitle', { name: target.label })} bodyClassName="flex flex-col p-0">
          <LogsBody key={`${target.kind}:${target.value}`} nodeId={nodeId} target={target} />
        </SheetContent>
      )}
    </Dialog>
  );
}

export function shortId(id: string): string {
  return id.replace(/^sha256:/, '').slice(0, 12);
}
