import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { t, type ServerGroup } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/confirm';

export function GroupManager({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const groups = useQuery({ queryKey: qk.groups, queryFn: () => api<ServerGroup[]>('/api/groups'), enabled: open });
  const inv = [qk.groups, qk.fleet];

  const create = useAction(() => api('/api/groups', { body: { name: name.trim(), sortOrder: (groups.data?.length ?? 0) + 1 } }), {
    success: false,
    invalidate: inv,
    onSuccess: () => setName(''),
  });
  const rename = useAction((g: ServerGroup) => api(`/api/groups/${g.id}`, { method: 'PUT', body: { name: g.name, sortOrder: g.sortOrder } }), {
    success: t('common.saved'),
    invalidate: inv,
  });
  const remove = useAction((id: number) => api(`/api/groups/${id}`, { method: 'DELETE' }), { success: t('common.deleted'), invalidate: inv });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('fleet.manageGroups')} description={t('fleet.groupDeleteHint')}>
        <div className="flex flex-col gap-2">
          {groups.data?.map((g) => (
            <div key={g.id} className="flex items-center gap-2">
              <Input
                defaultValue={g.name}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== g.name) rename.mutate({ ...g, name: v });
                }}
              />
              <Button
                variant="danger-ghost"
                size="icon"
                aria-label={t('common.delete')}
                onClick={async () => {
                  if (await confirm({ title: t('common.dangerConfirmTitle'), body: t('common.dangerConfirmBody', { name: g.name }), danger: true, confirmText: t('common.delete') })) {
                    remove.mutate(g.id);
                  }
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <form
            className="mt-2 flex items-center gap-2 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('fleet.newGroup')} />
            <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>
              <Plus /> {t('common.add')}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
