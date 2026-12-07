import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { FileText, RefreshCw, Trash2 } from 'lucide-react';
import { formatDateTime, t, type OpLoginLog, type OpOperationLog, type Paged } from '@ai1panel/shared';
import { errorMessage, nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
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

function LogStatus({ status, message }: { status: string; message?: string }) {
  const tone = status === 'Success' ? 'ok' : status === 'Failed' ? 'danger' : 'idle';
  const label = status === 'Success' || status === 'Failed' ? t(`logs.status.${status}`) : status || '–';
  return (
    <span title={message || undefined}>
      <Status tone={tone}>{label}</Status>
    </span>
  );
}

/** Search + paging state for the two paged audit tables. */
function usePagedLogs<T>(nodeId: number, kind: 'operation' | 'login') {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const info = useDebounced(search.trim(), 300);
  useEffect(() => setPage(1), [info]);
  const q = useQuery({
    queryKey: qk.node(nodeId, 'logs', kind, page, info),
    queryFn: () => nodeApi<Paged<T>>(nodeId, `logs/${kind}`, { page, pageSize: PAGE_SIZE, info }),
    placeholderData: keepPreviousData,
  });
  return { q, search, setSearch, page, setPage };
}

function CleanButton({ nodeId, logType }: { nodeId: number; logType: 'operation' | 'login' }) {
  const confirm = useConfirm();
  const clean = useAction(() => nodeApi(nodeId, 'logs/clean', { logType }), {
    success: t('logs.cleaned'),
    invalidate: [qk.node(nodeId, 'logs')],
  });
  const ask = async () => {
    const ok = await confirm({
      title: t('logs.clean'),
      body: t('logs.cleanConfirm', { type: t(`logs.tabs.${logType}`) }),
      danger: true,
      confirmText: t('common.clear'),
    });
    if (ok) clean.mutate();
  };
  return (
    <Button size="sm" variant="danger-ghost" disabled={clean.isPending} onClick={() => void ask()}>
      <Trash2 /> {t('logs.clean')}
    </Button>
  );
}

function OperationLogs({ nodeId }: { nodeId: number }) {
  const { q, search, setSearch, page, setPage } = usePagedLogs<OpOperationLog>(nodeId, 'operation');
  const items = q.data?.items ?? [];
  return (
    <Panel
      title={t('logs.tabs.operation')}
      actions={
        <>
          <SearchInput value={search} onChange={setSearch} />
          <CleanButton nodeId={nodeId} logType="operation" />
        </>
      }
    >
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <LoadingRows />
      ) : items.length === 0 ? (
        <EmptyState title={t('logs.noLogs')} />
      ) : (
        <Table className={cn(q.isPlaceholderData && 'opacity-60')}>
          <THead>
            <Tr>
              <Th>{t('logs.time')}</Th>
              <Th>{t('logs.source')}</Th>
              <Th>{t('logs.detail')}</Th>
              <Th>{t('logs.user')}</Th>
              <Th className="hidden md:table-cell">{t('logs.ip')}</Th>
              <Th>{t('common.status')}</Th>
            </Tr>
          </THead>
          <TBody>
            {items.map((l) => (
              <Tr key={l.id}>
                <Td className="tabular whitespace-nowrap text-meta text-muted">{formatDateTime(l.createdAt)}</Td>
                <Td className="whitespace-nowrap">{l.source || '–'}</Td>
                <Td className="max-w-[420px] truncate" title={l.detailZH || l.path}>
                  {l.detailZH || <Mono>{l.path}</Mono>}
                </Td>
                <Td className="whitespace-nowrap text-muted">{l.user || '–'}</Td>
                <Td className="hidden md:table-cell">
                  <Mono>{l.ip || '–'}</Mono>
                </Td>
                <Td>
                  <LogStatus status={l.status} message={l.message} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
    </Panel>
  );
}

function LoginLogs({ nodeId }: { nodeId: number }) {
  const { q, search, setSearch, page, setPage } = usePagedLogs<OpLoginLog>(nodeId, 'login');
  const items = q.data?.items ?? [];
  return (
    <Panel
      title={t('logs.tabs.login')}
      actions={
        <>
          <SearchInput value={search} onChange={setSearch} />
          <CleanButton nodeId={nodeId} logType="login" />
        </>
      }
    >
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <LoadingRows />
      ) : items.length === 0 ? (
        <EmptyState title={t('logs.noLogs')} />
      ) : (
        <Table className={cn(q.isPlaceholderData && 'opacity-60')}>
          <THead>
            <Tr>
              <Th>{t('logs.time')}</Th>
              <Th>{t('logs.ip')}</Th>
              <Th>{t('logs.address')}</Th>
              <Th className="hidden md:table-cell">{t('logs.agent')}</Th>
              <Th>{t('common.status')}</Th>
              <Th>{t('logs.message')}</Th>
            </Tr>
          </THead>
          <TBody>
            {items.map((l) => (
              <Tr key={l.id}>
                <Td className="tabular whitespace-nowrap text-meta text-muted">{formatDateTime(l.createdAt)}</Td>
                <Td>
                  <Mono className="text-fg">{l.ip || '–'}</Mono>
                </Td>
                <Td className="whitespace-nowrap">{l.address || '–'}</Td>
                <Td className="hidden max-w-[320px] truncate text-meta text-muted md:table-cell" title={l.agent}>
                  {l.agent || '–'}
                </Td>
                <Td>
                  <LogStatus status={l.status} message={l.message} />
                </Td>
                <Td className="max-w-[260px] truncate text-meta text-muted" title={l.message}>
                  {l.message || '–'}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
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
    <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <Panel title={t('logs.systemFile')} className="hidden self-start lg:block" bodyClassName="p-1.5">
        <ul className="flex flex-col gap-0.5">
          {list.map((f) => (
            <li key={f}>
              <button
                type="button"
                onClick={() => setPicked(f)}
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
            options={list.map((f) => ({ value: f, label: f }))}
            placeholder={t('logs.systemEmpty')}
          />
        </div>
        <LogViewer
          className="h-[calc(100dvh-240px)] min-h-[360px]"
          lines={lines}
          state={content.error ? 'error' : undefined}
          error={content.error ? errorMessage(content.error) : null}
          toolbarExtra={
            <>
              {content.isFetching && <Spinner className="text-white/60" />}
              {file && <Mono className="hidden text-white/60 sm:inline">{file}</Mono>}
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
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            aria-label={t('logs.title')}
            options={TABS.map((v) => ({ value: v, label: t(`logs.tabs.${v}`) }))}
          />
        }
      />
      {tab === 'operation' && <OperationLogs nodeId={nodeId} />}
      {tab === 'login' && <LoginLogs nodeId={nodeId} />}
      {tab === 'system' && <SystemLogs nodeId={nodeId} />}
    </div>
  );
}
