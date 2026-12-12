import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { t, type OpAppInstalled, type OpAppVersion } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useConfirm } from '@/components/ui/confirm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, SheetContent } from '@/components/ui/dialog';
import { Field } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { CodeEditor } from '@/components/ops/code-editor';
import { EmptyState, ErrorState, Spinner } from '@/components/ops/primitives';

export function AppUpgradeSheet({
  nodeId,
  target,
  onClose,
}: {
  nodeId: number;
  target: OpAppInstalled | null;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [backup, setBackup] = useState(true);
  const [pullImage, setPullImage] = useState(true);
  const [editCompose, setEditCompose] = useState(false);
  const [composeDraft, setComposeDraft] = useState<string | null>(null);

  useEffect(() => {
    setSelectedVersion(null);
    setBackup(true);
    setPullImage(true);
    setEditCompose(false);
    setComposeDraft(null);
  }, [target?.id]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'apps', 'update-versions', target?.id, selectedVersion ?? ''),
    queryFn: () =>
      nodeApi<OpAppVersion[]>(nodeId, 'apps/installed/update/versions', {
        appInstallId: target!.id,
        ...(selectedVersion ? { updateVersion: selectedVersion } : {}),
      }),
    enabled: !!target,
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
  });

  const versions = q.data ?? [];
  const activeVersion = useMemo(() => {
    if (!versions.length) return null;
    if (selectedVersion) return versions.find((v) => v.version === selectedVersion) ?? null;
    return versions[0]!;
  }, [versions, selectedVersion]);

  const composeBase = activeVersion?.dockerCompose ?? '';
  const composeContent = composeDraft ?? composeBase;

  const upgrade = useAction(
    (v: {
      installId: number;
      detailId: number;
      name: string;
      displayName: string;
      targetVersion: string;
      backup: boolean;
      pullImage: boolean;
      dockerCompose?: string;
    }) =>
      nodeApi(nodeId, 'apps/installed/op', {
        installId: v.installId,
        operate: 'upgrade',
        name: v.name,
        detailId: v.detailId,
        targetVersion: v.targetVersion,
        backup: v.backup,
        pullImage: v.pullImage,
        ...(v.dockerCompose !== undefined ? { dockerCompose: v.dockerCompose } : {}),
      }),
    {
      success: (v) => t('apps.upgradeStarted', { name: v.displayName }),
      invalidate: [qk.node(nodeId, 'apps')],
      onSuccess: onClose,
    },
  );

  const discardDraft = async () => composeDraft === null || composeDraft === composeBase ||
    await confirm({ title: t('common.discardChanges'), confirmText: t('common.discard'), danger: true });

  const canSubmit = !!target && !!activeVersion && !q.error && !q.isPlaceholderData && !q.isFetching && !upgrade.isPending && (!editCompose || !!composeContent.trim());

  const onSubmit = async () => {
    if (!canSubmit || !target || !activeVersion) return;
    if (!(await confirm({
      title: t('apps.upgradeTitle'),
      body: t('apps.upgradeConfirm', { name: target.name, from: target.version, to: activeVersion.version, backup: t(backup ? 'apps.withBackup' : 'apps.noBackup') }),
      confirmText: t('apps.upgradeSubmit'),
    }))) return;
    upgrade.mutate({
      installId: target.id,
      detailId: activeVersion.detailId,
      name: target.name,
      displayName: target.appName || target.name,
      targetVersion: activeVersion.version,
      backup,
      pullImage,
      ...(editCompose ? { dockerCompose: composeContent } : {}),
    });
  };

  return (
    <Dialog open={!!target} onOpenChange={async (open) => {
      if (!open && !upgrade.isPending && await discardDraft()) onClose();
    }}>
      {target && (
        <SheetContent
          width={editCompose ? 'xl' : 'md'}
          title={t('apps.upgradeTitle')}
          description={t('apps.upgradeDesc', { name: target.name || target.appName, version: target.version || '–' })}
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" disabled={upgrade.isPending}>
                  {t('common.cancel')}
                </Button>
              </DialogClose>
              <Button variant="primary" disabled={!canSubmit} onClick={onSubmit}>
                {upgrade.isPending ? t('apps.upgrading') : t('apps.upgradeSubmit')}
              </Button>
            </>
          }
        >
          {q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : q.isLoading ? (
            <div className="flex h-40 items-center justify-center">
              <Spinner />
            </div>
          ) : !activeVersion ? (
            <EmptyState title={t('apps.upgradeNoVersions')} action={selectedVersion && <Button onClick={() => setSelectedVersion(null)}>{t('common.back')}</Button>} />
          ) : (
            <div className="flex flex-col gap-4">
              <Field label={t('apps.upgradeTargetVersion')} htmlFor="app-upgrade-version">
                <Select
                  id="app-upgrade-version"
                  disabled={q.isFetching || upgrade.isPending}
                  value={activeVersion.version}
                  onValueChange={async (v) => {
                    if (!(await discardDraft())) return;
                    setSelectedVersion(v);
                    setComposeDraft(null);
                  }}
                  options={versions.map((v) => ({ value: v.version, label: v.version }))}
                />
              </Field>
              <div className="flex flex-col gap-2.5">
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-line bg-inset px-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-body font-medium text-fg">{t('apps.upgradeBackup')}</span>
                    <span className="block text-meta text-muted">{t('apps.upgradeBackupHint')}</span>
                  </span>
                  <Switch disabled={upgrade.isPending} checked={backup} onCheckedChange={setBackup} className="mt-0.5" />
                </label>
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-line bg-inset px-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-body font-medium text-fg">{t('apps.upgradePullImage')}</span>
                    <span className="block text-meta text-muted">{t('apps.upgradePullImageHint')}</span>
                  </span>
                  <Switch disabled={upgrade.isPending} checked={pullImage} onCheckedChange={setPullImage} className="mt-0.5" />
                </label>
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-line bg-inset px-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-body font-medium text-fg">{t('apps.upgradeEditCompose')}</span>
                    <span className="block text-meta text-muted">{t('apps.upgradeComposeHint')}</span>
                  </span>
                  <Switch
                    disabled={upgrade.isPending} checked={editCompose}
                    onCheckedChange={async (v) => {
                      if (!v && !(await discardDraft())) return;
                      setEditCompose(v);
                      if (!v) setComposeDraft(null);
                    }}
                    className="mt-0.5"
                  />
                </label>
              </div>
              {editCompose &&
                (q.isFetching ? (
                  <div className="flex h-64 items-center justify-center rounded-md border border-line bg-inset">
                    <Spinner />
                  </div>
                ) : (
                  <CodeEditor
                    key={activeVersion.version}
                    readOnly={upgrade.isPending}
                    value={composeContent}
                    onChange={setComposeDraft}
                    onSave={onSubmit}
                    language="yaml"
                    className="h-80"
                  />
                ))}
            </div>
          )}
        </SheetContent>
      )}
    </Dialog>
  );
}
