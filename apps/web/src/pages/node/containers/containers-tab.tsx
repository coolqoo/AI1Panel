import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, FileSearch, MoreHorizontal, Pause, Play, RotateCcw, ScrollText, Square, SquareTerminal, Trash2, Zap } from 'lucide-react';
import {
  formatBytes,
  formatPercent,
  t,
  type ContainerOperation,
  type OpContainer,
  type OpContainerStats,
} from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog, DialogClose, DialogContent, SheetContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { CodeEditor } from '@/components/ops/code-editor';
import { ErrorState, Mono, Panel, SearchInput, Spinner, Status, type Tone } from '@/components/ops/primitives';
import { LogsSheet, PAGE_SIZE, TableShell, useDebounced, type LogTarget, type Paged } from './shared';

const STATES = ['all', 'running', 'exited', 'paused', 'created', 'restarting', 'removing', 'dead'] as const;

export function stateTone(state: string): Tone {
  switch (state) {
    case 'running':
      return 'ok';
    case 'paused':
    case 'restarting':
    case 'removing':
      return 'warn';
    case 'dead':
      return 'danger';
    default:
      return 'idle';
  }
}

function stateLabel(state: string): string {
  return (STATES as readonly string[]).includes(state) ? t(`containers.state.${state}`) : state || t('common.unknown');
}

function sourceLabel(c: OpContainer): string {
  if (c.isFromApp) return t('containers.fromApp', { name: c.appName || c.appInstallName });
  if (c.isFromCompose) return t('containers.fromCompose');
  return t('containers.manual');
}

function InspectSheet({ nodeId, target, onClose }: { nodeId: number; target: OpContainer | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'containers', 'inspect', target?.containerID),
    queryFn: () => nodeApi<{ content: string }>(nodeId, `containers/inspect?id=${encodeURIComponent(target!.containerID)}`),
    enabled: !!target,
  });
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      {target && (
        <SheetContent width="lg" title={t('containers.inspectTitle', { name: target.name })} bodyClassName="flex flex-col p-0">
          {q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : q.data ? (
            <CodeEditor value={q.data.content} language="json" readOnly className="min-h-0 flex-1 rounded-none border-0" />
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

function UpgradeContainerDialog({ nodeId, target, onClose }: { nodeId: number; target: OpContainer | null; onClose: () => void }) {
  const [image, setImage] = useState('');
  const [forcePull, setForcePull] = useState(true);

  useEffect(() => {
    if (target) {
      setImage(target.imageName);
      setForcePull(true);
    }
  }, [target]);

  const upgrade = useAction(
    (v: { names: string[]; image: string; forcePull: boolean }) => nodeApi(nodeId, 'containers/upgrade', v),
    {
      success: (v) => t('containers.upgradeStarted', { name: v.names[0] ?? '' }),
      invalidate: [qk.node(nodeId, 'containers')],
      onSuccess: onClose,
    },
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!target || !image.trim() || upgrade.isPending) return;
    upgrade.mutate({ names: [target.name], image: image.trim(), forcePull });
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !upgrade.isPending && onClose()}>
      {target && (
        <DialogContent
          title={t('containers.upgradeTitle')}
          description={t('containers.upgradeDesc', { name: target.name })}
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" disabled={upgrade.isPending}>
                  {t('common.cancel')}
                </Button>
              </DialogClose>
              <Button variant="primary" type="submit" form="container-upgrade-form" disabled={!image.trim() || upgrade.isPending}>
                {upgrade.isPending ? t('containers.upgrading') : t('containers.upgradeSubmit')}
              </Button>
            </>
          }
        >
          <form id="container-upgrade-form" onSubmit={onSubmit} className="flex flex-col gap-4">
            {(target.isFromApp || target.isFromCompose) && (
              <div className="rounded-md border border-line bg-subtle px-3 py-2 text-meta text-muted">
                {target.isFromApp
                  ? t('containers.upgradeFromAppHint', { name: target.appName || target.appInstallName || target.name })
                  : t('containers.upgradeFromComposeHint')}
              </div>
            )}
            <Field label={t('containers.upgradeImage')} htmlFor="container-upgrade-image">
              <Input
                id="container-upgrade-image"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder={t('containers.upgradeImagePlaceholder')}
                className="font-mono"
                autoFocus
              />
            </Field>
            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-line bg-inset px-3 py-2.5">
              <span className="min-w-0">
                <span className="block text-body font-medium text-fg">{t('containers.upgradeForcePull')}</span>
                <span className="block text-meta text-muted">{t('containers.upgradeForcePullHint')}</span>
              </span>
              <Switch checked={forcePull} onCheckedChange={setForcePull} className="mt-0.5" />
            </label>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

export function ContainersTab({ nodeId }: { nodeId: number }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [state, setState] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState<LogTarget | null>(null);
  const [inspect, setInspect] = useState<OpContainer | null>(null);
  const [upgrading, setUpgrading] = useState<OpContainer | null>(null);
  const debounced = useDebounced(name.trim());

  const q = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'containers', 'list', { page, name: debounced, state }),
    queryFn: () => nodeApi<Paged<OpContainer>>(nodeId, 'containers/search', { page, pageSize: PAGE_SIZE, name: debounced, state }),
    placeholderData: keepPreviousData,
  });
  const stats = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'containers', 'stats'),
    queryFn: () => nodeApi<OpContainerStats[]>(nodeId, 'containers/stats'),
    refetchInterval: 5_000,
  });
  const statsById = useMemo(() => new Map((stats.data ?? []).map((s) => [s.containerID, s])), [stats.data]);

  const operate = useAction(
    ({ name: n, operation }: { name: string; operation: ContainerOperation }) => nodeApi(nodeId, 'containers/operate', { names: [n], operation }),
    {
      success: (v) => t('containers.opDone', { op: t(`containers.op.${v.operation}`), name: v.name }),
      invalidate: [qk.node(nodeId, 'containers')],
    },
  );

  const run = async (c: OpContainer, operation: ContainerOperation) => {
    if (operation === 'remove' || operation === 'kill') {
      const ok = await confirm({
        title: t(`containers.op.${operation}`),
        body: t(operation === 'remove' ? 'containers.removeConfirm' : 'containers.killConfirm', { name: c.name }),
        danger: true,
        confirmText: t(`containers.op.${operation}`),
      });
      if (!ok) return;
    }
    operate.mutate({ name: c.name, operation });
  };

  const busy = (c: OpContainer) => operate.isPending && operate.variables?.name === c.name;

  return (
    <Panel
      actions={
        <div className="flex w-full flex-wrap items-center gap-2">
          <SearchInput
            value={name}
            onChange={(v) => {
              setName(v);
              setPage(1);
            }}
            placeholder={t('containers.searchPlaceholder')}
          />
          <Select
            value={state}
            onValueChange={(v) => {
              setState(v);
              setPage(1);
            }}
            aria-label={t('common.status')}
            className="h-8 w-full sm:w-36"
            options={STATES.map((s) => ({ value: s, label: t(`containers.state.${s}`) }))}
          />
        </div>
      }
    >
      <TableShell query={q} empty={t('containers.empty')} filtered={!!debounced || state !== 'all'} page={page} onPage={setPage}>
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th className="hidden lg:table-cell">{t('containers.image')}</Th>
                <Th>{t('common.status')}</Th>
                <Th className="hidden 2xl:table-cell">{t('containers.ports')}</Th>
                <Th className="hidden 2xl:table-cell">{t('containers.source')}</Th>
                <Th className="hidden text-right sm:table-cell">{t('containers.cpu')}</Th>
                <Th className="hidden text-right sm:table-cell">{t('containers.memory')}</Th>
                <Th className="hidden md:table-cell">{t('containers.runTime')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((c) => {
                const s = statsById.get(c.containerID);
                const running = c.state === 'running';
                const ports = c.ports ?? [];
                return (
                  <Tr key={c.containerID} className="hover:bg-subtle/50">
                    <Td>
                      <div className="max-w-[9.5rem] truncate font-medium sm:max-w-[14rem]" title={c.name}>
                        {c.name}
                      </div>
                      <Mono className="block max-w-[9.5rem] truncate sm:max-w-[14rem] lg:hidden" title={c.imageName}>
                        {c.imageName}
                      </Mono>
                    </Td>
                    <Td className="hidden lg:table-cell">
                      <Mono className="block max-w-[12rem] truncate" title={c.imageName}>
                        {c.imageName}
                      </Mono>
                    </Td>
                    <Td>
                      <Status tone={stateTone(c.state)}>{stateLabel(c.state)}</Status>
                    </Td>
                    <Td className="hidden 2xl:table-cell">
                      {ports.length ? (
                        <Mono className="block max-w-[13rem] truncate" title={ports.join('\n')}>
                          {ports.join(', ')}
                        </Mono>
                      ) : (
                        <span className="text-meta text-muted">–</span>
                      )}
                    </Td>
                    <Td className="hidden whitespace-nowrap text-meta text-muted 2xl:table-cell">{sourceLabel(c)}</Td>
                    <Td className="tabular hidden whitespace-nowrap text-right text-meta sm:table-cell">{running && s ? formatPercent(s.cpuPercent, 1) : '–'}</Td>
                    <Td className="tabular hidden whitespace-nowrap text-right text-meta sm:table-cell" title={s && running ? `${formatBytes(s.memoryUsage)} / ${formatBytes(s.memoryLimit)}` : undefined}>
                      {running && s ? formatBytes(s.memoryUsage) : '–'}
                    </Td>
                    <Td className="tabular hidden whitespace-nowrap text-meta text-muted md:table-cell">{running ? c.runTime || '–' : '–'}</Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={t('containers.logs')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="hidden sm:inline-flex"
                            aria-label={t('containers.logs')}
                            onClick={() => setLogs({ kind: 'container', value: c.name, label: c.name })}
                          >
                            <ScrollText />
                          </Button>
                        </Tooltip>
                        <Tooltip content={running ? t('containers.op.stop') : t('containers.op.start')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy(c)}
                            aria-label={running ? t('containers.op.stop') : t('containers.op.start')}
                            onClick={() => void run(c, running ? 'stop' : 'start')}
                          >
                            {busy(c) ? <Spinner /> : running ? <Square /> : <Play />}
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem icon={<ScrollText />} onSelect={() => setLogs({ kind: 'container', value: c.name, label: c.name })}>
                              {t('containers.logs')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<RotateCcw />} onSelect={() => void run(c, 'restart')}>
                              {t('containers.op.restart')}
                            </DropdownMenuItem>
                            {c.state === 'paused' ? (
                              <DropdownMenuItem icon={<Play />} onSelect={() => void run(c, 'unpause')}>
                                {t('containers.op.unpause')}
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem icon={<Pause />} disabled={!running} onSelect={() => void run(c, 'pause')}>
                                {t('containers.op.pause')}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem icon={<Zap />} disabled={!running && c.state !== 'paused'} onSelect={() => void run(c, 'kill')}>
                              {t('containers.op.kill')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={<ArrowUpCircle />} onSelect={() => setUpgrading(c)}>
                              {t('containers.op.upgrade')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<FileSearch />} onSelect={() => setInspect(c)}>
                              {t('containers.inspect')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              icon={<SquareTerminal />}
                              disabled={!running}
                              onSelect={() => navigate(`/nodes/${nodeId}/terminal?container=${c.containerID}&name=${encodeURIComponent(c.name)}`)}
                            >
                              {t('containers.terminal')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={<Trash2 />} danger onSelect={() => void run(c, 'remove')}>
                              {t('containers.op.remove')}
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
      <LogsSheet nodeId={nodeId} target={logs} onClose={() => setLogs(null)} />
      <InspectSheet nodeId={nodeId} target={inspect} onClose={() => setInspect(null)} />
      <UpgradeContainerDialog nodeId={nodeId} target={upgrading} onClose={() => setUpgrading(null)} />
    </Panel>
  );
}
