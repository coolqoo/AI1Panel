import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { t, type ServerGroup } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ops/primitives';
import { useConfirm } from '@/components/ui/confirm';

export function GroupManager({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<ServerGroup | null>(null);
  const groups = useQuery({ queryKey: qk.groups, queryFn: () => api<ServerGroup[]>('/api/groups'), enabled: open });
  const inv = [qk.groups, qk.fleet];

  const create = useAction(() => api('/api/groups', { body: { name: name.trim(), sortOrder: (groups.data?.length ?? 0) + 1 } }), {
    success: false,
    invalidate: inv,
    onSuccess: () => setName(''),
  });
  const rename = useAction((g: ServerGroup) => api(`/api/groups/${g.id}`, { method: 'PUT', body: { name: g.name, sortOrder: g.sortOrder } }), {
    success: t('common.saved'),
    onSuccess: () => setEditing(null),
    invalidate: inv,
  });
  const remove = useAction((id: number) => api(`/api/groups/${id}`, { method: 'DELETE' }), { success: t('common.deleted'), invalidate: inv });

  const pending = rename.isPending || create.isPending || remove.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('fleet.manageGroups')} description={t('fleet.groupDeleteHint')}>
        <div className="flex flex-col gap-2">
          {groups.isLoading ? <LoadingRows rows={2} /> : groups.error ? (
            <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />
          ) : !groups.data?.length ? <EmptyState title={t('common.empty')} /> : groups.data.map((g) => (
            editing?.id === g.id ? (
              <form key={g.id} className="flex items-center gap-2" onSubmit={(e) => {
                e.preventDefault();
                const value = editing.name.trim();
                if (value && value !== g.name && !pending) rename.mutate({ ...g, name: value });
              }}>
                <Input autoFocus value={editing.name} aria-label={t('server.group')} onChange={(e) => setEditing({ ...g, name: e.target.value })} />
                <Button type="submit" size="icon" variant="primary" aria-label={t('common.save')} disabled={pending || !editing.name.trim() || editing.name.trim() === g.name}><Check /></Button>
                <Button size="icon" variant="ghost" aria-label={t('common.cancel')} disabled={pending} onClick={() => setEditing(null)}><X /></Button>
              </form>
            ) : (
              <div key={g.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 break-words font-medium">{g.name}</span>
                <Button size="icon" variant="ghost" aria-label={`${t('common.edit')} ${g.name}`} disabled={pending || !!editing} onClick={() => setEditing(g)}>
                  <Pencil />
                </Button>
                <Button size="icon" variant="danger-ghost" aria-label={`${t('common.delete')} ${g.name}`} disabled={pending || !!editing}
                  onClick={async () => {
                    const body = <>{t('common.dangerConfirmBody', { name: g.name })} {t('fleet.groupDeleteHint')}</>;
                    if (await confirm({ title: t('common.dangerConfirmTitle'), body, danger: true, confirmText: t('common.delete') })) remove.mutate(g.id);
                  }}>
                  <Trash2 />
                </Button>
              </div>
            )
          ))}
          <form
            className="mt-2 flex items-center gap-2 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !pending && !editing && groups.data && !groups.error) create.mutate();
            }}
          >
            <Input aria-label={t('fleet.newGroup')} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('fleet.newGroup')} />
            <Button type="submit" variant="primary" disabled={!name.trim() || pending || !!editing || !groups.data || !!groups.error}>
              <Plus /> {t('common.add')}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
