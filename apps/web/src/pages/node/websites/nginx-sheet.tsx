import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { t, type OpWebsite } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useConfirm } from '@/components/ui/confirm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, SheetContent } from '@/components/ui/dialog';
import { CodeEditor } from '@/components/ops/code-editor';
import { ErrorState, LoadingRows, Spinner } from '@/components/ops/primitives';

/** Keeps the last non-null value so sheet content survives the close animation. */
export function useSticky<T>(value: T | null): T | null {
  const last = useRef(value);
  if (value !== null) last.current = value;
  return value ?? last.current;
}

export function NginxSheet({ nodeId, site, onClose }: { nodeId: number; site: OpWebsite | null; onClose: () => void }) {
  const confirm = useConfirm();
  const shown = useSticky(site);
  const open = site !== null;
  const [draft, setDraft] = useState<string | null>(null);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'nginx', shown?.id),
    queryFn: () => nodeApi<{ path: string; content: string }>(nodeId, `websites/${shown!.id}/nginx`),
    enabled: open && !!shown,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => setDraft(null), [site?.id]);

  const save = useAction((content: string) => nodeApi(nodeId, `websites/${shown!.id}/nginx`, { content, name: shown!.primaryDomain }), {
    success: t('websites.nginxSaved'),
    onSuccess: onClose,
    invalidate: [qk.node(nodeId, 'websites')],
  });

  const dirty = draft !== null && draft !== q.data?.content;
  const onSave = async () => {
    if (!dirty || q.error || save.isPending || !draft?.trim() || !shown) return;
    if (!(await confirm({ title: t('websites.saveReload'), body: t('websites.reloadConfirm', { name: shown.primaryDomain }), confirmText: t('websites.saveReload') }))) return;
    save.mutate(draft);
  };

  return (
    <Dialog open={open} onOpenChange={async (next) => {
      if (next || save.isPending) return;
      if (!dirty || await confirm({ title: t('common.discardChanges'), confirmText: t('common.discard'), danger: true })) onClose();
    }}>
      <SheetContent
        width="xl"
        title={shown ? t('websites.nginxTitle', { name: shown.primaryDomain }) : t('websites.nginxConfig')}
        description={q.data?.path || undefined}
        bodyClassName="flex flex-col"
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </DialogClose>
            <Button variant="primary" disabled={!dirty || !!q.error || !draft?.trim() || save.isPending} onClick={onSave}>
              {save.isPending && <Spinner className="text-accent-fg" />}
              {save.isPending ? t('common.saving') : t('websites.saveReload')}
            </Button>
          </>
        }
      >
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading || !q.data ? (
          <LoadingRows rows={10} />
        ) : (
          <CodeEditor
            key={shown?.id}
            readOnly={save.isPending}
            value={draft ?? q.data.content}
            onChange={setDraft}
            onSave={onSave}
            language="nginx"
            className="min-h-[320px] flex-1"
          />
        )}
      </SheetContent>
    </Dialog>
  );
}
