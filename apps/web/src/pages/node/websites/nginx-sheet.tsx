import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { t, type OpWebsite } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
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

  // reset local edits whenever a (re)loaded config arrives or the sheet reopens
  useEffect(() => setDraft(null), [q.data, site?.id]);

  const save = useAction((content: string) => nodeApi(nodeId, `websites/${shown!.id}/nginx`, { content, name: shown!.primaryDomain }), {
    success: t('websites.nginxSaved'),
    invalidate: [qk.node(nodeId, 'websites')],
  });

  const dirty = draft !== null && draft !== q.data?.content;
  const onSave = () => {
    if (!dirty || save.isPending || draft === null) return;
    save.mutate(draft);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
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
            <Button variant="primary" disabled={!dirty || save.isPending} onClick={onSave}>
              {save.isPending && <Spinner className="text-accent-fg" />}
              {save.isPending ? t('common.saving') : t('common.save')}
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
            key={`${shown?.id}-${q.dataUpdatedAt}`}
            value={q.data.content}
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
