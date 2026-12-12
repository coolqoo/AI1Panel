import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, History, MoreHorizontal, Pencil, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatDateTime, t, type OpCronjob, type Paged } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Pagination, Panel, SearchInput } from '@/components/ops/primitives';
import { CronjobFormSheet } from './cronjob-form';
import { RecordsSheet } from './records-sheet';
import { RunStatus } from './run-status';
import { useDebounced } from './use-debounced';

const PAGE_SIZE = 20;

function typeLabel(type: string) {
  const key = `cronjobs.typeLabel.${type}`;
  const label = t(key);
  return label === key ? type : label;
}

export default function CronjobsPage() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const info = useDebounced(search.trim(), 300);
  const [failedOnly, setFailedOnly] = useState(false);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'cronjobs', 'list', page, info),
    queryFn: () => nodeApi<Paged<OpCronjob>>(nodeId, 'cronjobs/search', { page, pageSize: PAGE_SIZE, info }),
  });
  const items = q.data?.items ?? [];
  const failed = items.filter((job) => job.lastRecordStatus === 'Failed');
  const visible = failedOnly ? failed : items;
  useEffect(() => {
    if (page > 1 && q.data && !items.length) setPage(1);
  }, [q.data, page, items.length]);
  const invalidate = [qk.node(nodeId, 'cronjobs')];

  // create / edit drawer
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<OpCronjob | null>(null);
  const [formKey, setFormKey] = useState(0);
  const openForm = (job: OpCronjob | null) => {
    setEditing(job);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  // records drawer
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [recordsJob, setRecordsJob] = useState<OpCronjob | null>(null);
  const openRecords = (job: OpCronjob) => {
    setRecordsJob(job);
    setRecordsOpen(true);
  };

  const setStatus = useAction((v: { id: number; status: 'Enable' | 'Disable'; name: string }) => nodeApi(nodeId, 'cronjobs/status', v), {
    success: (v) => (v.status === 'Enable' ? t('cronjobs.enabledToast') : t('cronjobs.disabledToast')),
    invalidate,
  });
  const run = useAction((job: OpCronjob) => nodeApi(nodeId, 'cronjobs/handle', { id: job.id, name: job.name }), {
    success: t('cronjobs.runStarted'),
    invalidate,
  });
  const remove = useAction((job: OpCronjob) => nodeApi(nodeId, 'cronjobs/delete', { ids: [job.id], name: job.name }), {
    success: t('common.deleted'),
    invalidate,
  });

  const busy = run.isPending || setStatus.isPending || remove.isPending;
  const askRun = async (job: OpCronjob) => {
    if (await confirm({
      title: t('cronjobs.runNow'),
      body: t('cronjobs.confirmRun', { name: job.name, id: job.id, type: typeLabel(job.type) }),
      confirmText: t('cronjobs.runNow'),
      danger: true,
    })) run.mutate(job);
  };
  const askDelete = async (job: OpCronjob) => {
    const ok = await confirm({
      title: t('common.dangerConfirmTitle'),
      body: t('cronjobs.deleteConfirm', { name: job.name, id: job.id }),
      danger: true,
      confirmText: t('common.delete'),
    });
    if (ok) remove.mutate(job);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('cronjobs.title')}
        actions={
          <>
            <Button size="icon" aria-label={t('common.refresh')} disabled={q.isFetching} onClick={() => void q.refetch()}>
              <RefreshCw />
            </Button>
            <Button variant="primary" onClick={() => openForm(null)}>
              <Plus /> {t('cronjobs.create')}
            </Button>
          </>
        }
      />

      <Panel
        title={
          <Segmented
            aria-label={t('cronjobs.lastRun')}
            value={failedOnly ? 'failed' : 'all'}
            onChange={(v) => setFailedOnly(v === 'failed')}
            options={[
              { value: 'all', label: t('cronjobs.thisPage'), count: items.length },
              { value: 'failed', label: t('cronjobs.lastFailed'), count: failed.length },
            ]}
          />
        }
        actions={<SearchInput value={search} placeholder={t('cronjobs.search')} onChange={(value) => { setSearch(value); setPage(1); }} />}
      >
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading || info !== search.trim() ? (
          <LoadingRows />
        ) : visible.length === 0 ? (
          info || failedOnly ? (
            <EmptyState
              title={failedOnly ? t('cronjobs.noFailed') : t('common.noResults')}
              action={<Button onClick={() => { setFailedOnly(false); setPage(1); setSearch(''); }}>{t('common.resetFilters')}</Button>}
            />
          ) : (
            <EmptyState icon={<CalendarClock />} title={t('cronjobs.empty')} body={t('cronjobs.emptyBody')} />
          )
        ) : (
          <Table className="[&_table]:table-fixed">
            <THead>
              <Tr>
                <Th>{t('cronjobs.name')}</Th>
                <Th className="hidden w-[20%] md:table-cell">{t('cronjobs.spec')}</Th>
                <Th className="w-16">{t('cronjobs.enabled')}</Th>
                <Th className="hidden w-44 sm:table-cell">{t('cronjobs.lastRun')}</Th>
                <Th className="hidden w-28 text-right xl:table-cell">{t('cronjobs.retainCopies')}</Th>
                <Th className="w-24 text-right sm:w-32">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {visible.map((job) => {
                const enabled = job.status === 'Enable';
                const lastTime = formatDateTime(job.lastRecordTime);
                const neverRan = !job.lastRecordStatus;
                const isShell = job.type === 'shell';
                const statusPending = setStatus.isPending && setStatus.variables?.id === job.id;
                return (
                  <Tr key={job.id}>
                    <Td className="py-2">
                      <button
                        type="button"
                        className="block w-full truncate text-left font-medium hover:text-accent hover:underline"
                        title={job.name}
                        aria-label={t('cronjobs.recordsTitle', { name: job.name })}
                        onClick={() => openRecords(job)}
                      >
                        {job.name}
                      </button>
                      <div className="truncate text-meta text-muted">{typeLabel(job.type)} · #{job.id}</div>
                      <Mono className="block break-all md:hidden">{job.spec}</Mono>
                      <div className="text-meta text-muted sm:hidden">
                        {neverRan ? t('cronjobs.never') : <><RunStatus status={job.lastRecordStatus} /> <span className="tabular">{lastTime}</span></>}
                      </div>
                    </Td>
                    <Td className="hidden break-all md:table-cell">
                      <Mono className="text-fg">{job.spec}</Mono>
                    </Td>
                    <Td>
                      <Switch
                        checked={statusPending ? setStatus.variables?.status === 'Enable' : enabled}
                        disabled={busy}
                        aria-label={`${t('cronjobs.enabled')} · ${job.name}`}
                        onCheckedChange={(v) => setStatus.mutate({ id: job.id, status: v ? 'Enable' : 'Disable', name: job.name })}
                      />
                    </Td>
                    <Td className="hidden whitespace-nowrap sm:table-cell">
                      {neverRan ? (
                        <span className="text-meta text-muted">{t('cronjobs.never')}</span>
                      ) : (
                        <span className="flex flex-col gap-0.5">
                          <RunStatus status={job.lastRecordStatus} />
                          <span className="tabular text-meta text-muted">{lastTime}</span>
                        </span>
                      )}
                    </Td>
                    <Td className="tabular hidden text-right text-muted xl:table-cell">{job.retainCopies}</Td>
                    <Td className="whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={t('cronjobs.runNow')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`${t('cronjobs.runNow')} · ${job.name}`}
                            disabled={busy}
                            onClick={() => void askRun(job)}
                          >
                            <Play />
                          </Button>
                        </Tooltip>
                        <Tooltip content={t('cronjobs.records')}>
                          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label={`${t('cronjobs.records')} · ${job.name}`} onClick={() => openRecords(job)}>
                            <History />
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`${t('common.more')} · ${job.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <div className="sm:hidden">
                              <DropdownMenuItem icon={<History />} onSelect={() => openRecords(job)}>
                                {t('cronjobs.records')}
                              </DropdownMenuItem>
                            </div>
                            <DropdownMenuItem icon={<Pencil />} disabled={!isShell || busy} onSelect={() => openForm(job)}>
                              {t('common.edit')}
                            </DropdownMenuItem>
                            {!isShell && <DropdownMenuLabel>{t('cronjobs.editInPanel')}</DropdownMenuLabel>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={<Trash2 />} danger disabled={busy} onSelect={() => void askDelete(job)}>
                              {t('common.delete')}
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
        <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
      </Panel>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <CronjobFormSheet key={formKey} nodeId={nodeId} job={editing} onDone={() => setFormOpen(false)} />
      </Dialog>

      <Dialog open={recordsOpen} onOpenChange={setRecordsOpen}>
        {recordsOpen && <RecordsSheet nodeId={nodeId} job={recordsJob} />}
      </Dialog>
    </div>
  );
}
