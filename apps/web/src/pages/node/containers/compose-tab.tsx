import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, FileCode, MoreHorizontal, Play, PowerOff, RefreshCw, RotateCcw, ScrollText, Square, Trash2 } from 'lucide-react';
import { formatDateTime, t, type ComposeOperation, type OpCompose } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog, DialogClose, SheetContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { CodeEditor } from '@/components/ops/code-editor';
import { ErrorState, Mono, Panel, SearchInput, Spinner, Status, type Tone } from '@/components/ops/primitives';
import { LogsSheet, PAGE_SIZE, TableShell, useDebounced, type LogTarget, type Paged } from './shared';

function composeTone(c: OpCompose): Tone {
  if (c.containerCount > 0 && c.runningCount >= c.containerCount) return 'ok';
  if (c.runningCount > 0) return 'warn';
  return 'idle';
}

function YamlSheet({ nodeId, target, onClose }: { nodeId: number; target: OpCompose | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'compose', 'content', target?.path),
    queryFn: () => nodeApi<{ path: string; content: string }>(nodeId, `containers/compose/content?path=${encodeURIComponent(target!.path)}`),
    enabled: !!target,
    staleTime: 0,
    gcTime: 0,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [forcePull, setForcePull] = useState(false);
  useEffect(() => {
    setDraft(null);
    setForcePull(false);
  }, [target?.path]);

  const save = useAction(
    (v: { name: string; path: string; content: string; env: string; forcePull: boolean }) => nodeApi(nodeId, 'containers/compose/update', v),
    { success: t('containers.compose.saved'), invalidate: [qk.node(nodeId, 'containers')], onSuccess: onClose },
  );
  const original = q.data?.content ?? '';
  const content = draft ?? original;
  const dirty = draft !== null && draft !== original;
  const doSave = () => {
    if (!target || !q.data || save.isPending || !content.trim()) return;
    save.mutate({ name: target.name, path: target.path, content, env: target.env ?? '', forcePull });
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      {target && (
        <SheetContent
          width="xl"
          title={t('containers.compose.yamlTitle', { name: target.name })}
          description={dirty ? t('containers.compose.unsaved') : target.path}
          bodyClassName="flex flex-col p-0"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-meta text-muted">
                <Switch checked={forcePull} onCheckedChange={setForcePull} />
                {t('containers.compose.forcePull')}
              </label>
              <div className="flex items-center gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">{t('common.cancel')}</Button>
                </DialogClose>
                <Button variant="primary" disabled={!q.data || save.isPending || !content.trim()} onClick={doSave}>
                  {save.isPending ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </div>
          }
        >
          {q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : q.data ? (
            <CodeEditor value={original} onChange={setDraft} onSave={doSave} language="yaml" className="min-h-0 flex-1 rounded-none border-0" />
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <Spinner />
            </div>
          )}
        </SheetContent>
      )}
    </Dialog>
  );
}

export function ComposeTab({ nodeId }: { nodeId: number }) {
  const confirm = useConfirm();
  const [info, setInfo] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<OpCompose | null>(null);
  const [logs, setLogs] = useState<LogTarget | null>(null);
  const debounced = useDebounced(info.trim());

  const q = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'compose', 'list', { page, info: debounced }),
    queryFn: () => nodeApi<Paged<OpCompose>>(nodeId, 'containers/compose/search', { page, pageSize: PAGE_SIZE, info: debounced }),
    placeholderData: keepPreviousData,
  });

  const operate = useAction(
    (v: { name: string; path: string; operation: ComposeOperation; forcePull?: boolean }) => nodeApi(nodeId, 'containers/compose/operate', v),
    {
      success: (v) =>
        v.operation === 'delete'
          ? t('common.deleted')
          : v.operation === 'rebuild' && v.forcePull
            ? t('containers.compose.rebuildPullStarted')
            : t('common.operationDone'),
      invalidate: [qk.node(nodeId, 'containers')],
    },
  );

  const run = async (c: OpCompose, operation: ComposeOperation, forcePull = false) => {
    if (operation === 'delete' || operation === 'down') {
      const ok = await confirm({
        title: operation === 'delete' ? t('common.dangerConfirmTitle') : t('containers.compose.down'),
        body: t(operation === 'delete' ? 'containers.compose.deleteConfirm' : 'containers.compose.downConfirm', { name: c.name }),
        danger: true,
        confirmText: operation === 'delete' ? t('common.delete') : t('containers.compose.down'),
      });
      if (!ok) return;
    }
    operate.mutate({ name: c.name, path: c.path, operation, forcePull });
  };

  return (
    <Panel
      actions={
        <SearchInput
          value={info}
          onChange={(v) => {
            setInfo(v);
            setPage(1);
          }}
          placeholder={t('containers.compose.searchPlaceholder')}
        />
      }
    >
      <TableShell query={q} empty={t('containers.compose.empty')} filtered={!!debounced} page={page} onPage={setPage}>
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th>{t('common.status')}</Th>
                <Th className="hidden md:table-cell">{t('containers.compose.workdir')}</Th>
                <Th className="hidden sm:table-cell">{t('containers.compose.createdBy')}</Th>
                <Th className="hidden lg:table-cell">{t('common.createdAt')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((c) => {
                const busy = operate.isPending && operate.variables?.name === c.name;
                return (
                  <Tr key={c.path || c.name} className="hover:bg-subtle/50">
                    <Td className="max-w-56">
                      <div className="truncate font-medium" title={c.name}>
                        {c.name}
                      </div>
                      <Mono className="block truncate md:hidden" title={c.workdir}>
                        {c.workdir}
                      </Mono>
                    </Td>
                    <Td>
                      <Status tone={composeTone(c)}>
                        <span className="tabular">{t('containers.compose.containers', { running: c.runningCount, total: c.containerCount })}</span>
                      </Status>
                    </Td>
                    <Td className="hidden max-w-72 md:table-cell">
                      <Mono className="block truncate" title={c.workdir}>
                        {c.workdir}
                      </Mono>
                    </Td>
                    <Td className="hidden whitespace-nowrap text-meta text-muted sm:table-cell">{c.createdBy || '–'}</Td>
                    <Td className="tabular hidden whitespace-nowrap text-meta text-muted lg:table-cell">{formatDateTime(c.createdAt)}</Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={t('containers.compose.logs')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('containers.compose.logs')}
                            disabled={!c.path}
                            onClick={() => setLogs({ kind: 'compose', value: c.path, label: c.name })}
                          >
                            <ScrollText />
                          </Button>
                        </Tooltip>
                        <Tooltip content={t('containers.compose.editYaml')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('containers.compose.editYaml')}
                            disabled={!c.path || c.composeFileExists === false}
                            onClick={() => setEditing(c)}
                          >
                            <FileCode />
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')} disabled={busy}>
                              {busy ? <Spinner /> : <MoreHorizontal />}
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem icon={<Play />} onSelect={() => void run(c, 'up')}>
                              {t('containers.compose.up')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RotateCcw />} onSelect={() => void run(c, 'restart')}>
                              {t('containers.compose.restart')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<Square />} onSelect={() => void run(c, 'stop')}>
                              {t('containers.compose.stop')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RefreshCw />} onSelect={() => void run(c, 'rebuild')}>
                              {t('containers.compose.rebuild')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<ArrowUpCircle />} onSelect={() => void run(c, 'rebuild', true)}>
                              {t('containers.compose.rebuildPull')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<PowerOff />} onSelect={() => void run(c, 'down')}>
                              {t('containers.compose.down')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={<Trash2 />} danger onSelect={() => void run(c, 'delete')}>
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
      </TableShell>
      <YamlSheet nodeId={nodeId} target={editing} onClose={() => setEditing(null)} />
      <LogsSheet nodeId={nodeId} target={logs} onClose={() => setLogs(null)} />
    </Panel>
  );
}
