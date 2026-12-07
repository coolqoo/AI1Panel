import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, History, MoreHorizontal, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { formatDateTime, t, type OpCronjob, type Paged } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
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
  useEffect(() => setPage(1), [info]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'cronjobs', 'list', page, info),
    queryFn: () => nodeApi<Paged<OpCronjob>>(nodeId, 'cronjobs/search', { page, pageSize: PAGE_SIZE, info }),
    placeholderData: keepPreviousData,
  });
  const items = q.data?.items ?? [];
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

  const askDelete = async (job: OpCronjob) => {
    const ok = await confirm({
      title: t('common.dangerConfirmTitle'),
      body: t('cronjobs.deleteConfirm', { name: job.name }),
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
          <Button variant="primary" onClick={() => openForm(null)}>
            <Plus /> {t('cronjobs.create')}
          </Button>
        }
      />

      <Panel title={t('cronjobs.title')} actions={<SearchInput value={search} onChange={setSearch} />}>
        {q.error && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading ? (
          <LoadingRows />
        ) : items.length === 0 ? (
          info ? (
            <EmptyState title={t('common.noResults')} />
          ) : (
            <EmptyState icon={<CalendarClock />} title={t('cronjobs.empty')} body={t('cronjobs.emptyBody')} />
          )
        ) : (
          <Table className={cn(q.isPlaceholderData && 'opacity-60')}>
            <THead>
              <Tr>
                <Th>{t('cronjobs.name')}</Th>
                <Th>{t('cronjobs.spec')}</Th>
                <Th>{t('cronjobs.enabled')}</Th>
                <Th>{t('cronjobs.lastRun')}</Th>
                <Th className="hidden text-right lg:table-cell">{t('cronjobs.retainCopies')}</Th>
                <Th className="w-0 text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((job) => {
                const enabled = job.status === 'Enable';
                const lastTime = formatDateTime(job.lastRecordTime);
                const neverRan = !job.lastRecordStatus || lastTime === '–';
                const isShell = job.type === 'shell';
                const statusPending = setStatus.isPending && setStatus.variables?.id === job.id;
                return (
                  <Tr key={job.id}>
                    <Td className="max-w-[280px] py-2">
                      <div className="truncate font-medium" title={job.name}>
                        {job.name}
                      </div>
                      <div className="truncate text-meta text-muted">{typeLabel(job.type)}</div>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Mono className="text-fg">{job.spec}</Mono>
                    </Td>
                    <Td>
                      <Switch
                        checked={statusPending ? setStatus.variables?.status === 'Enable' : enabled}
                        disabled={statusPending}
                        aria-label={enabled ? t('cronjobs.status.Enable') : t('cronjobs.status.Disable')}
                        onCheckedChange={(v) => setStatus.mutate({ id: job.id, status: v ? 'Enable' : 'Disable', name: job.name })}
                      />
                    </Td>
                    <Td className="whitespace-nowrap">
                      {neverRan ? (
                        <span className="text-meta text-muted">{t('cronjobs.never')}</span>
                      ) : (
                        <span className="flex items-center gap-2.5">
                          <RunStatus status={job.lastRecordStatus} />
                          <span className="tabular text-meta text-muted">{lastTime}</span>
                        </span>
                      )}
                    </Td>
                    <Td className="tabular hidden text-right text-muted lg:table-cell">{job.retainCopies}</Td>
                    <Td className="whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={t('cronjobs.runNow')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('cronjobs.runNow')}
                            disabled={run.isPending && run.variables?.id === job.id}
                            onClick={() => run.mutate(job)}
                          >
                            <Play />
                          </Button>
                        </Tooltip>
                        <Tooltip content={t('cronjobs.records')}>
                          <Button variant="ghost" size="icon" aria-label={t('cronjobs.records')} onClick={() => openRecords(job)}>
                            <History />
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem icon={<Pencil />} disabled={!isShell} onSelect={() => openForm(job)}>
                              {t('common.edit')}
                            </DropdownMenuItem>
                            {!isShell && <DropdownMenuLabel>{t('cronjobs.editInPanel')}</DropdownMenuLabel>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={<Trash2 />} danger onSelect={() => void askDelete(job)}>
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
        <RecordsSheet nodeId={nodeId} job={recordsJob} />
      </Dialog>
    </div>
  );
}
