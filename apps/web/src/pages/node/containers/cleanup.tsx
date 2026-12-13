import { useState } from 'react';
import { Eraser, RefreshCw } from 'lucide-react';
import { formatBytes, formatDateTime, t, type CleanupPreview, type CleanupResult } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingRows, Mono, Spinner, Status } from '@/components/ops/primitives';

export function CleanupButton({ nodeId, kind }: { nodeId: number; kind: 'images' | 'volumes' }) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const confirm = useConfirm();
  const title = t(`containers.cleanup.${kind}`);
  const volumes = kind === 'volumes';
  const warning = t(volumes ? 'containers.cleanup.volumeWarning' : 'containers.cleanup.imageWarning');
  // Each preview issues a one-use ticket: never cache or refetch it on focus.
  const scan = useAction(() => nodeApi<CleanupPreview>(nodeId, 'containers/cleanup/preview', { kind }), { success: false });
  const run = useAction((ticket: string) => nodeApi<{ results: CleanupResult[] }>(nodeId, 'containers/cleanup/execute', {
    kind, ids, ticket, confirmed: true,
  }), { success: false, invalidate: [qk.node(nodeId, 'containers', kind)] });
  const refresh = () => {
    setIds([]);
    run.reset();
    scan.mutate();
  };
  const data = scan.data;
  const target = data && (
    <span className="block break-all">
      <strong className="text-fg">{data.node.name}</strong>
      <Mono className="block">{data.node.url}</Mono>
    </span>
  );
  const selected = data?.items.filter((item) => ids.includes(item.id)) ?? [];
  const ask = async () => {
    if (!data || !selected.length || !run.isIdle) return;
    if (await confirm({
      title: t('containers.cleanup.confirm', { title, count: selected.length }), target, danger: true,
      confirmText: t('common.delete'),
      body: <>
        <p className="text-danger">{warning}</p>
        <ul className="mt-3 divide-y divide-line">
          {selected.map((item) => (
            <li key={item.id} className="break-all py-1.5">
              {item.tag && <strong className="block text-fg">{item.tag}</strong>}
              <Mono>{item.id}</Mono>
            </li>
          ))}
        </ul>
      </>,
    })) run.mutate(data.ticket);
  };
  const results = run.data?.results;
  return (
    <>
      <Button size="sm" onClick={() => { setOpen(true); refresh(); }}><Eraser />{title}</Button>
      <Dialog open={open} onOpenChange={(v) => !run.isPending && setOpen(v)}>
        <SheetContent title={title} width="lg" footer={
          <>
            <Button disabled={scan.isPending || run.isPending} onClick={refresh}><RefreshCw />{t('containers.cleanup.rescan')}</Button>
            {run.isIdle || run.isPending ? (
              <Button variant="danger" disabled={!selected.length || run.isPending} onClick={() => void ask()}>
                {run.isPending && <Spinner />}{t('containers.cleanup.submit', { count: selected.length })}
              </Button>
            ) : <Button onClick={() => setOpen(false)}>{t('common.close')}</Button>}
          </>
        }>
          {scan.error ? <ErrorState error={scan.error} /> : !data ? <LoadingRows /> : (
            <div className="space-y-3">
              {target}
              {run.error ? (
                <div role="alert">
                  <p className="text-warn">{t('containers.cleanup.uncertain')}</p>
                  <ErrorState error={run.error} />
                </div>
              ) : results ? (
                <div aria-live="polite">
                  <p className="mb-2 font-medium">{t('containers.cleanup.summary', {
                    count: results.filter((v) => v.status === 'removed').length, total: results.length,
                  })}</p>
                  {results.map(({ id, status }) => (
                    <div key={id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3">
                      <Mono className="min-w-0 break-all">{id}</Mono>
                      <Status tone={status === 'removed' ? 'ok' : 'warn'}>{t(`containers.cleanup.${status}`)}</Status>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <p className="text-meta text-muted">{t(volumes ? 'containers.cleanup.volumeHint' : 'containers.cleanup.imageHint')}</p>
                  <p className={volumes ? 'text-warn' : 'text-meta text-muted'}>{warning}</p>
                  <p className="tabular font-medium">{t('containers.cleanup.count', { count: data.items.length, total: data.total })}</p>
                  {!data.items.length ? <EmptyState title={t('containers.cleanup.empty')} /> : (
                    <div className="divide-y divide-line border-y border-line">
                      {data.items.map((item) => {
                        const checked = ids.includes(item.id);
                        return (
                          <label key={item.id} className="flex cursor-pointer items-start gap-3 py-3 hover:bg-subtle/50">
                            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-accent" checked={checked}
                              disabled={run.isPending || (!checked && ids.length >= 20)}
                              onChange={() => setIds(checked ? ids.filter((id) => id !== item.id) : [...ids, item.id])} />
                            <span className="min-w-0 flex-1 break-all">
                              <span className="block font-medium">{volumes ? item.id : item.tag || t('containers.cleanup.untagged')}</span>
                              <Mono className="block">{item.mountpoint ?? item.id}</Mono>
                              <span className="tabular block text-meta text-muted">
                                {volumes ? t(item.anonymous ? 'containers.cleanup.anonymous' : 'containers.cleanup.named') : formatBytes(item.size)}
                                {' · '}{formatDateTime(item.createdAt)}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </SheetContent>
      </Dialog>
    </>
  );
}
