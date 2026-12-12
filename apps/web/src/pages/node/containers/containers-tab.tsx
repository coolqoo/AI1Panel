import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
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
import { ErrorState, Mono, Spinner, Status, type Tone } from '@/components/ops/primitives';
import { ResourceList, PAGE_SIZE, useListSearch, type Paged } from '@/components/ops/resource-list';
import { LogsSheet, type LogTarget } from './shared';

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
            <div className="flex flex-wrap items-baseline gap-2 text-meta text-muted">
              {t('containers.image')} <Mono className="break-all">{target.imageName}</Mono>
            </div>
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
  const search = useListSearch();
  const { page, setPage, term: name } = search;
  const [state, setState] = useState<string>('all');
  const [logs, setLogs] = useState<LogTarget | null>(null);
  const [inspect, setInspect] = useState<OpContainer | null>(null);
  const [upgrading, setUpgrading] = useState<OpContainer | null>(null);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'containers', 'list', { page, name, state }),
    queryFn: () => nodeApi<Paged<OpContainer>>(nodeId, 'containers/search', { page, pageSize: PAGE_SIZE, name, state }),
  });
  const stats = useQuery({
    queryKey: qk.node(nodeId, 'containers', 'containers', 'stats'),
    queryFn: () => nodeApi<OpContainerStats[]>(nodeId, 'containers/stats'),
    refetchInterval: 5_000,
  });
  const statsById = useMemo(() => new Map((stats.error ? [] : stats.data ?? []).map((s) => [s.containerID, s])), [stats.data, stats.error]);

  const operate = useAction(
    ({ name: n, operation }: { name: string; operation: ContainerOperation }) => nodeApi(nodeId, 'containers/operate', { names: [n], operation }),
    {
      success: (v) => t('containers.opDone', { op: t(`containers.op.${v.operation}`), name: v.name }),
      invalidate: [qk.node(nodeId, 'containers')],
    },
  );

  const run = async (c: OpContainer, operation: ContainerOperation) => {
    if (operation !== 'start' && operation !== 'unpause') {
      const ok = await confirm({
        title: t(`containers.op.${operation}`),
        body: t(operation === 'remove' ? 'containers.removeConfirm' : operation === 'kill' ? 'containers.killConfirm' : 'containers.interrupt', {
          name: c.name, op: t(`containers.op.${operation}`),
        }),
        danger: operation === 'remove' || operation === 'kill',
        confirmText: t(`containers.op.${operation}`),
      });
      if (!ok) return;
    }
    operate.mutate({ name: c.name, operation });
  };

  const busy = (c: OpContainer) => operate.isPending && operate.variables?.name === c.name;

  return (
    <>
      {!!stats.error && <p role="status" className="text-meta text-warn">{t('containers.statsUnavailable')}</p>}
      <ResourceList
        query={q}
        search={search}
        placeholder={t('containers.searchPlaceholder')}
        empty={t('containers.empty')}
        resetFilters={state !== 'all' ? () => setState('all') : undefined}
        controls={
          <Select
            value={state}
            onValueChange={(v) => {
              setState(v);
              setPage(1);
            }}
            aria-label={t('common.status')}
            className="h-8 w-32"
            options={STATES.map((s) => ({ value: s, label: t(`containers.state.${s}`) }))}
          />
        }
      >
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th>{t('common.status')}</Th>
                <Th className="hidden xl:table-cell">{t('containers.ports')}</Th>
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
                const canStart = !running && !['paused', 'restarting', 'removing'].includes(c.state);
                const terminal = () => navigate(`/nodes/${nodeId}/terminal?container=${encodeURIComponent(c.containerID)}&name=${encodeURIComponent(c.name)}`);
                return (
                  <Tr key={c.containerID} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-56">
                      <button className="block max-w-full truncate font-medium hover:text-accent hover:underline" title={c.name} onClick={() => setInspect(c)}>
                        {c.name}
                      </button>
                      <Mono className="block truncate" title={c.imageName}>{c.imageName}</Mono>
                      {running && s && <div className="tabular mt-1 text-meta text-muted sm:hidden">{t('containers.cpu')} {formatPercent(s.cpuPercent, 1)} · {formatBytes(s.memoryUsage)}</div>}
                    </Td>
                    <Td>
                      <Status tone={stateTone(c.state)}>{stateLabel(c.state)}</Status>
                      <span className="hidden max-w-36 truncate text-meta text-muted lg:block" title={sourceLabel(c)}>{sourceLabel(c)}</span>
                    </Td>
                    <Td className="hidden max-w-44 xl:table-cell">
                      <Mono className="block truncate" title={ports.join('\n')}>{ports.join(', ') || '–'}</Mono>
                    </Td>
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
                            aria-label={t('containers.logs')}
                            onClick={() => setLogs({ kind: 'container', value: c.name, label: c.name })}
                          >
                            <ScrollText />
                          </Button>
                        </Tooltip>
                        {running && (
                          <Tooltip content={t('containers.terminal')}>
                            <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label={t('containers.terminal')} onClick={terminal}>
                              <SquareTerminal />
                            </Button>
                          </Tooltip>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`${c.name} · ${t('common.more')}`} disabled={busy(c)}>
                              {busy(c) ? <Spinner /> : <MoreHorizontal />}
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            {canStart && <DropdownMenuItem icon={<Play />} onSelect={() => void run(c, 'start')}>{t('containers.op.start')}</DropdownMenuItem>}
                            {running && <DropdownMenuItem icon={<Square />} onSelect={() => void run(c, 'stop')}>{t('containers.op.stop')}</DropdownMenuItem>}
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
                              onSelect={terminal}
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
      </ResourceList>
      <LogsSheet nodeId={nodeId} target={logs} onClose={() => setLogs(null)} />
      <InspectSheet nodeId={nodeId} target={inspect} onClose={() => setInspect(null)} />
      <UpgradeContainerDialog nodeId={nodeId} target={upgrading} onClose={() => setUpgrading(null)} />
    </>
  );
}
