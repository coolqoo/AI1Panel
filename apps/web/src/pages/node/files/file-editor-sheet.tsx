import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Save } from 'lucide-react';
import { formatBytes, t } from '@ai1panel/shared';
import { ApiError, nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { CodeEditor, languageFor } from '@/components/ops/code-editor';
import { EmptyState, ErrorState, LoadingRows, Spinner } from '@/components/ops/primitives';
import { downloadUrl } from './file-utils';

interface ContentResp {
  path: string;
  content: string;
  size: number;
}

/**
 * Right-hand drawer editing one text file. Mount it with `key={path}` so each
 * file starts with a fresh draft; the parent unmounts it via `onClose`.
 */
export function FileEditorSheet({ nodeId, path, name, onClose }: { nodeId: number; path: string; name: string; onClose: () => void }) {
  const confirm = useConfirm();
  const q = useQuery({
    queryKey: qk.node(nodeId, 'file-content', path),
    queryFn: () => nodeApi<ContentResp>(nodeId, 'files/content', { path }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  const [baseline, setBaseline] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (q.data && baseline === null) {
      setBaseline(q.data.content);
      setDraft(q.data.content);
    }
  }, [q.data, baseline]);

  const dirty = baseline !== null && draft !== baseline;

  const save = useAction((content: string) => nodeApi(nodeId, 'files/save', { path, content }), {
    success: t('files.editorSaved'),
    invalidate: [qk.node(nodeId, 'files')],
    onSuccess: (_r, content) => setBaseline(content),
  });

  const doSave = () => {
    if (!dirty || save.isPending) return;
    save.mutate(draft);
  };

  const requestClose = async () => {
    if (dirty) {
      const ok = await confirm({
        title: t('files.unsavedTitle'),
        body: t('files.unsavedBody', { name }),
        danger: true,
        confirmText: t('files.discard'),
      });
      if (!ok) return;
    }
    onClose();
  };

  const tooLarge = q.error instanceof ApiError && q.error.message === 'files.tooLarge';

  return (
    <Dialog open onOpenChange={(open) => !open && void requestClose()}>
      <SheetContent
        width="xl"
        title={t('files.editorTitle', { name })}
        description={path}
        bodyClassName="flex flex-col p-3"
        footer={
          <>
            <span className="tabular mr-auto self-center text-meta text-muted">
              {dirty ? t('files.unsaved') : q.data ? formatBytes(new Blob([draft]).size) : ''}
            </span>
            <Button variant="secondary" onClick={() => void requestClose()}>
              {t('common.close')}
            </Button>
            <Button variant="primary" disabled={!dirty || save.isPending} onClick={doSave}>
              {save.isPending ? <Spinner className="text-accent-fg" /> : <Save />}
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </>
        }
      >
        {q.isLoading ? (
          <LoadingRows rows={8} />
        ) : tooLarge ? (
          <EmptyState
            title={t('files.tooLarge')}
            action={
              <Button size="sm" asChild>
                <a href={downloadUrl(nodeId, path)} download={name}>
                  <Download /> {t('files.download')}
                </a>
              </Button>
            }
          />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : baseline !== null ? (
          <CodeEditor className="min-h-0 flex-1" value={baseline} onChange={setDraft} language={languageFor(name)} onSave={doSave} />
        ) : null}
      </SheetContent>
    </Dialog>
  );
}
