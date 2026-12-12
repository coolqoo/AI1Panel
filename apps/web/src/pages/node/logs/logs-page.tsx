import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { FileText, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react';
import { formatDateTime, t, type OpLoginLog, type OpOperationLog, type Paged } from '@ai1panel/shared';
import { errorMessage, nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useConfirm } from '@/components/ui/confirm';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { LogViewer } from '@/components/ops/log-viewer';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Pagination, Panel, SearchInput, Spinner, Status } from '@/components/ops/primitives';
import { useDebounced } from './use-debounced';

type Tab = 'operation' | 'login' | 'system';
const TABS: Tab[] = ['operation', 'login', 'system'];
const PAGE_SIZE = 20;

type AuditItem = OpOperationLog | OpLoginLog;

function AuditLogs({ nodeId, kind }: { nodeId: number; kind: Exclude<Tab, 'system'> }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [failedOnly, setFailedOnly] = useState(false);
  const info = useDebounced(search.trim());
  const q = useQuery({
    queryKey: qk.node(nodeId, 'logs', kind, page, info),
    queryFn: () => nodeApi<Paged<AuditItem>>(nodeId, `logs/${kind}`, { page, pageSize: PAGE_SIZE, info }),
  });
  const items = q.data?.items ?? [];
  const failed = items.filter((row) => row.status === 'Failed');
  const visible = failedOnly ? failed : items;
  const total = q.data?.total ?? 0;
  const confirm = useConfirm();
  const clean = useAction(() => nodeApi(nodeId, 'logs/clean', { logType: kind }), {
    success: t('logs.cleaned'),
    invalidate: [qk.node(nodeId, 'logs', kind)],
    onSuccess: () => setPage(1),
  });
  async function askClean() {
    const ok = await confirm({
      title: t('logs.clean'),
      body: t('logs.cleanConfirm', { type: t(`logs.tabs.${kind}`) }),
      danger: true,
      confirmText: t('common.clear'),
    });
    if (ok) clean.mutate();
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <Segmented
          aria-label={t('logs.pageStatus')}
          value={failedOnly ? 'failed' : 'all'}
          onChange={(v) => setFailedOnly(v === 'failed')}
          options={[
            { value: 'all', label: t('logs.thisPage'), count: items.length },
            { value: 'failed', label: t('logs.status.Failed'), count: failed.length },
          ]}
        />
        <SearchInput
          className="order-last w-full sm:order-none sm:ml-auto"
          value={search}
          placeholder={t(kind === 'operation' ? 'logs.searchOperation' : 'logs.searchLogin')}
          onChange={(value) => { setSearch(value); setPage(1); }}
        />
        <Button size="icon" className="ml-auto sm:ml-0" aria-label={t('common.refresh')} disabled={q.isFetching} onClick={() => void q.refetch()}>
          {q.isFetching ? <Spinner /> : <RefreshCw />}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" aria-label={t('common.more')}><MoreHorizontal /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem danger icon={<Trash2 />} disabled={clean.isPending} onSelect={() => void askClean()}>
              {t('logs.clean')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || search.trim() !== info ? (
        <LoadingRows />
      ) : !visible.length ? (
        <EmptyState
          title={failedOnly ? t('logs.noFailed') : info ? t('common.noResults') : t('logs.noLogs')}
          action={(failedOnly || info || page > 1) && (
            <Button size="sm" onClick={() => { setSearch(''); setFailedOnly(false); setPage(1); }}>{t('common.resetFilters')}</Button>
          )}
        />
      ) : (
        <Table className="[&_table]:table-fixed">
          <THead>
            <Tr>
              <Th className="w-20">{t('common.status')}</Th>
              <Th>{t(kind === 'operation' ? 'logs.detail' : 'logs.agent')}</Th>
              <Th className="hidden w-[29%] sm:table-cell">{t('logs.origin')}</Th>
              <Th className="hidden w-44 lg:table-cell">{t('logs.time')}</Th>
            </Tr>
          </THead>
          <TBody>
            {visible.map((l) => {
              const success = l.status === 'Success';
              const failure = l.status === 'Failed';
              const time = formatDateTime(l.createdAt);
              const origin = [l.user, l.ip].filter(Boolean).join(' · ') || '–';
              const operation = 'path' in l;
              const summary = operation ? l.detailZH || l.detailEN || l.path : l.address || l.ip;
              const detail = operation ? [l.method, l.path].filter(Boolean).join(' ') : l.agent;
              return (
                <Tr key={l.id}>
                  <Td className="align-top py-3">
                    <Status tone={failure ? 'danger' : success ? 'ok' : 'idle'}>
                      {failure || success ? t(`logs.status.${l.status}`) : l.status || '–'}
                    </Status>
                  </Td>
                  <Td className="py-2.5">
                    <details>
                      <summary className="cursor-pointer break-words font-medium [overflow-wrap:anywhere] hover:text-accent">
                        {operation && l.source && <span className="mr-2 text-meta text-muted">{l.source}</span>}
                        {summary || t('common.details')}
                      </summary>
                      <Mono className="mt-1 block whitespace-pre-wrap break-all">{detail || '–'}</Mono>
                    </details>
                    {l.message && <p className={cn('mt-0.5 break-words text-meta [overflow-wrap:anywhere]', failure ? 'text-danger' : 'text-muted')}>{l.message}</p>}
                    <div className="tabular mt-1 text-meta text-muted lg:hidden">
                      <span className="mr-2 break-all sm:hidden">{origin}</span>
                      <span className="inline-block whitespace-nowrap">{time}</span>
                    </div>
                  </Td>
                  <Td className="hidden sm:table-cell"><Mono className="break-all">{origin}</Mono></Td>
                  <Td className="tabular hidden text-meta text-muted lg:table-cell">{time}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
    </Panel>
  );
}

function SystemLogs({ nodeId }: { nodeId: number }) {
  const files = useQuery({
    queryKey: qk.node(nodeId, 'logs', 'system', 'files'),
    queryFn: () => nodeApi<string[]>(nodeId, 'logs/system/files'),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const list = files.data ?? [];
  const file = picked && list.includes(picked) ? picked : (list[0] ?? null);

  const content = useQuery({
    queryKey: qk.node(nodeId, 'logs', 'system', 'read', file),
    queryFn: () => nodeApi<{ name: string; content: string }>(nodeId, 'logs/system/read', { name: file }),
    enabled: !!file,
  });

  const refresh = () => {
    void files.refetch();
    if (file) void content.refetch();
  };

  if (files.error && !files.data) {
    return (
      <Panel>
        <ErrorState error={files.error} onRetry={() => void files.refetch()} />
      </Panel>
    );
  }
  if (files.isLoading) {
    return (
      <Panel>
        <LoadingRows rows={4} />
      </Panel>
    );
  }
  if (list.length === 0) {
    return (
      <Panel>
        <EmptyState icon={<FileText />} title={t('logs.noFiles')} />
      </Panel>
    );
  }

  const lines = content.data ? content.data.content.split('\n') : [];

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <Panel title={t('logs.systemFile')} className="hidden self-start lg:block" bodyClassName="max-h-[65dvh] overflow-y-auto p-1.5">
        <ul className="flex flex-col gap-0.5">
          {list.map((f) => (
            <li key={f}>
              <button
                type="button"
                onClick={() => setPicked(f)}
                aria-pressed={f === file}
                title={f}
                className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-body transition-ui',
                  f === file ? 'bg-accent-soft font-medium text-accent' : 'text-fg hover:bg-subtle',
                )}
              >
                <FileText className="size-4 shrink-0 opacity-70" />
                <span className="truncate font-mono text-meta">{f}</span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="lg:hidden">
          <Select
            aria-label={t('logs.systemFile')}
            value={file ?? ''}
            onValueChange={setPicked}
            options={list.map((f) => ({ value: f, label: <span className="block max-w-[60vw] truncate">{f}</span> }))}
            placeholder={t('logs.systemEmpty')}
          />
        </div>
        <LogViewer
          key={file}
          className="h-[calc(100dvh-248px)] min-h-[360px]"
          lines={lines}
          state={content.error ? 'error' : undefined}
          error={content.error ? errorMessage(content.error) : null}
          toolbarExtra={
            <>
              {content.isFetching && <Spinner className="text-white/60" />}
              {file && <Mono className="hidden max-w-48 truncate text-white/60 xl:inline" title={file}>{file}</Mono>}
              <Tooltip content={t('common.refresh')}>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="text-white/70 hover:bg-white/10 hover:text-white"
                  onClick={refresh}
                  aria-label={t('common.refresh')}
                >
                  <RefreshCw />
                </Button>
              </Tooltip>
            </>
          }
        />
      </div>
    </div>
  );
}

export default function LogsPage() {
  const nodeId = useNodeId();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') as Tab | null;
  const tab: Tab = raw && TABS.includes(raw) ? raw : 'operation';

  const setTab = (v: Tab) => {
    const next = new URLSearchParams(params);
    next.set('tab', v);
    setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('logs.title')}
        description={tab === 'system' ? t('logs.snapshot') : t('logs.readHint')}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            aria-label={t('logs.title')}
            options={TABS.map((v) => ({ value: v, label: t(`logs.tabs.${v}`) }))}
          />
        }
      />
      {tab === 'system' ? <SystemLogs nodeId={nodeId} /> : <AuditLogs key={tab} nodeId={nodeId} kind={tab} />}
    </div>
  );
}
