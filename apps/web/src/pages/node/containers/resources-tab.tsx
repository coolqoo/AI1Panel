import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Trash2 } from 'lucide-react';
import { formatBytes, formatDateTime, t, type OpImage, type OpNetwork, type OpVolume } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { Mono, Spinner, Status } from '@/components/ops/primitives';
import { ResourceList, PAGE_SIZE, useListSearch, type Paged } from '@/components/ops/resource-list';
import { CleanupButton } from './cleanup';
import { shortId } from './shared';

type Kind = 'images' | 'networks' | 'volumes';

/** Search + paging state and list query shared by the simple resource tabs. */
function useResourceList<T>(nodeId: number, kind: Kind) {
  const search = useListSearch();
  const { page, term: info } = search;
  const query = useQuery({
    queryKey: qk.node(nodeId, 'containers', kind, 'list', { page, info }),
    queryFn: () => nodeApi<Paged<T>>(nodeId, `containers/${kind}/search`, { page, pageSize: PAGE_SIZE, info }),
  });
  return { query, search, placeholder: t(`containers.${kind}.searchPlaceholder`), empty: t(`containers.${kind}.empty`) };
}

function useRemove(nodeId: number, kind: Kind) {
  const confirm = useConfirm();
  const act = useAction((name: string) => nodeApi(nodeId, `containers/${kind}/remove`, { names: [name], force: false }), {
    success: t('common.deleted'),
    invalidate: [qk.node(nodeId, 'containers')],
  });
  const ask = async (name: string, label: string) => {
    const ok = await confirm({
      title: t('common.dangerConfirmTitle'),
      body: t(`containers.${kind}.removeConfirm`, { name: label }),
      danger: true,
      confirmText: t('common.delete'),
    });
    if (ok) act.mutate(name);
  };
  return { ask, pendingFor: (name: string) => act.isPending && act.variables === name };
}

function RemoveButton({ pending, disabled, hint, onClick }: { pending: boolean; disabled?: boolean; hint?: ReactNode; onClick: () => void }) {
  return (
    <Tooltip content={hint ?? t('common.delete')}>
      {/* span keeps the tooltip working on a disabled button */}
      <span className="inline-flex">
        <Button variant="ghost" size="icon" aria-label={t('common.delete')} disabled={pending || disabled} onClick={onClick} className="hover:text-danger">
          {pending ? <Spinner /> : <Trash2 />}
        </Button>
      </span>
    </Tooltip>
  );
}

function ActionsTh() {
  return (
    <Th className="text-right">
      <span className="sr-only">{t('common.actions')}</span>
    </Th>
  );
}

function PullDialog({ nodeId, open, onOpenChange }: { nodeId: number; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [image, setImage] = useState('');
  const pull = useAction((name: string) => nodeApi(nodeId, 'containers/images/pull', { image: name }), {
    success: t('containers.images.pullStarted'),
    invalidate: [qk.node(nodeId, 'containers')],
    onSuccess: () => {
      setImage('');
      onOpenChange(false);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (image.trim() && !pull.isPending) pull.mutate(image.trim());
  };
  return (
    <Dialog open={open} onOpenChange={(value) => !pull.isPending && onOpenChange(value)}>
      <DialogContent
        title={t('containers.images.pull')}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </DialogClose>
            <Button variant="primary" type="submit" form="pull-image-form" disabled={!image.trim() || pull.isPending}>
              {pull.isPending && <Spinner className="text-accent-fg" />}
              {t('containers.images.pull')}
            </Button>
          </>
        }
      >
        <form id="pull-image-form" onSubmit={submit}>
          <Field label={t('containers.images.imageName')} htmlFor="pull-image-input">
            <Input
              id="pull-image-input"
              autoFocus
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder={t('containers.images.pullPlaceholder')}
              className="font-mono"
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ImagesTab({ nodeId }: { nodeId: number }) {
  const list = useResourceList<OpImage>(nodeId, 'images');
  const remove = useRemove(nodeId, 'images');
  const [pullOpen, setPullOpen] = useState(false);
  return (
    <>
      <ResourceList
        {...list}
        controls={<CleanupButton nodeId={nodeId} kind="images" />}
        actions={
          <Button variant="primary" size="sm" onClick={() => setPullOpen(true)}>
            <Download /> {t('containers.images.pull')}
          </Button>
        }
      >
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('containers.images.tags')}</Th>
                <Th className="hidden text-right sm:table-cell">{t('common.size')}</Th>
                <Th>{t('common.status')}</Th>
                <Th className="hidden md:table-cell">{t('common.createdAt')}</Th>
                <ActionsTh />
              </Tr>
            </THead>
            <TBody>
              {items.map((img) => {
                const tags = (img.tags ?? []).filter(Boolean);
                const label = tags[0] ?? shortId(img.id);
                return (
                  <Tr key={img.id} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-72">
                      <details className="group">
                        <summary className="cursor-pointer truncate font-medium group-open:whitespace-normal group-open:break-all" title={tags.join('\n') || img.id}>
                          {label}
                        </summary>
                        <Mono className="block break-all">{[...tags.slice(1), img.id].join(' · ')}</Mono>
                      </details>
                      <Mono className="tabular">{shortId(img.id)} <span className="sm:hidden">· {formatBytes(img.size)}</span></Mono>
                    </Td>
                    <Td className="tabular hidden whitespace-nowrap text-right text-meta sm:table-cell">{formatBytes(img.size)}</Td>
                    <Td>
                      <Status tone={img.isUsed ? 'ok' : 'idle'}>{img.isUsed ? t('containers.images.used') : t('containers.images.unused')}</Status>
                    </Td>
                    <Td className="tabular hidden whitespace-nowrap text-meta text-muted md:table-cell">{formatDateTime(img.createdAt)}</Td>
                    <Td className="text-right">
                      <RemoveButton
                        pending={remove.pendingFor(img.id)}
                        disabled={img.isUsed}
                        hint={img.isUsed ? t('containers.images.inUseHint') : undefined}
                        onClick={() => void remove.ask(img.id, [...tags, shortId(img.id)].join(' · '))}
                      />
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </ResourceList>
      <PullDialog nodeId={nodeId} open={pullOpen} onOpenChange={setPullOpen} />
    </>
  );
}

const BUILTIN_NETWORKS = new Set(['bridge', 'host', 'none']);

export function NetworksTab({ nodeId }: { nodeId: number }) {
  const list = useResourceList<OpNetwork>(nodeId, 'networks');
  const remove = useRemove(nodeId, 'networks');
  return (
    <ResourceList {...list}>
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th>{t('containers.networks.driver')}</Th>
                <Th className="hidden sm:table-cell">{t('containers.networks.subnet')}</Th>
                <Th className="hidden md:table-cell">{t('containers.networks.gateway')}</Th>
                <Th className="hidden lg:table-cell">{t('common.createdAt')}</Th>
                <ActionsTh />
              </Tr>
            </THead>
            <TBody>
              {items.map((n) => {
                const builtin = BUILTIN_NETWORKS.has(n.name);
                return (
                  <Tr key={n.id || n.name} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-56">
                      <div className="break-all font-medium">{n.name}</div>
                      <Mono className="block break-all sm:hidden">{n.subnet}</Mono>
                      {n.gateway && <Mono className="block break-all md:hidden">{t('containers.networks.gateway')} {n.gateway}</Mono>}
                      {builtin && <span className="text-meta text-muted">{t('containers.networks.system')}</span>}
                    </Td>
                    <Td className="text-meta text-muted">{n.driver || '–'}</Td>
                    <Td className="hidden max-w-56 break-all sm:table-cell">
                      <Mono>{n.subnet || '–'}</Mono>
                    </Td>
                    <Td className="hidden max-w-48 break-all md:table-cell">
                      <Mono>{n.gateway || '–'}</Mono>
                    </Td>
                    <Td className="tabular hidden whitespace-nowrap text-meta text-muted lg:table-cell">{formatDateTime(n.createdAt)}</Td>
                    <Td className="text-right">
                      <RemoveButton
                        pending={remove.pendingFor(n.name)}
                        disabled={builtin}
                        hint={builtin ? t('containers.networks.builtin') : undefined}
                        onClick={() => void remove.ask(n.name, n.name)}
                      />
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        )}
    </ResourceList>
  );
}

export function VolumesTab({ nodeId }: { nodeId: number }) {
  const list = useResourceList<OpVolume>(nodeId, 'volumes');
  const remove = useRemove(nodeId, 'volumes');
  return (
    <ResourceList {...list} controls={<CleanupButton nodeId={nodeId} kind="volumes" />}>
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('common.name')}</Th>
                <Th>{t('containers.volumes.driver')}</Th>
                <Th className="hidden md:table-cell">{t('containers.volumes.mountpoint')}</Th>
                <Th className="hidden lg:table-cell">{t('common.createdAt')}</Th>
                <ActionsTh />
              </Tr>
            </THead>
            <TBody>
              {items.map((v) => (
                <Tr key={v.name} className="hover:bg-subtle/50">
                  <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-56">
                    <div className="break-all font-medium">{v.name}</div>
                    <Mono className="block break-all md:hidden">{v.mountpoint}</Mono>
                  </Td>
                  <Td className="text-meta text-muted">{v.driver || '–'}</Td>
                  <Td className="hidden max-w-72 md:table-cell">
                    <Mono className="block truncate" title={v.mountpoint}>
                      {v.mountpoint || '–'}
                    </Mono>
                  </Td>
                  <Td className="tabular hidden whitespace-nowrap text-meta text-muted lg:table-cell">{formatDateTime(v.createdAt)}</Td>
                  <Td className="text-right">
                    <RemoveButton pending={remove.pendingFor(v.name)} onClick={() => void remove.ask(v.name, [v.name, v.mountpoint].filter(Boolean).join(' · '))} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
    </ResourceList>
  );
}
