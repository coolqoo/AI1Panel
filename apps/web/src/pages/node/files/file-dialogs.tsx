import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { joinPath, t, type OpFileInfo } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ops/primitives';
import { isValidName, withArchiveSuffix, type CompressType } from './file-utils';

export type FileDialogState =
  | { kind: 'new'; isDir: boolean }
  | { kind: 'rename'; file: OpFileInfo }
  | { kind: 'chmod'; file: OpFileInfo }
  | { kind: 'compress'; files: OpFileInfo[] };

const FORM_ID = 'files-dialog-form';

function FormDialog({
  title,
  description,
  pending,
  canSubmit,
  onSubmit,
  onClose,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  pending: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit && !pending) onSubmit();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={title}
        description={description}
        className="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit" form={FORM_ID} disabled={!canSubmit || pending}>
              {pending && <Spinner className="text-accent-fg" />}
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
          {children}
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Props {
  nodeId: number;
  dir: string;
  state: FileDialogState;
  onClose: () => void;
  /** called after a successful compress so the page can clear its selection */
  onDone?: () => void;
}

/** Renders the small centred form for the given dialog state. Mount with a key per open. */
export function FileDialog(props: Props) {
  switch (props.state.kind) {
    case 'new':
      return <NewDialog {...props} isDir={props.state.isDir} />;
    case 'rename':
      return <RenameDialog {...props} file={props.state.file} />;
    case 'chmod':
      return <ChmodDialog {...props} file={props.state.file} />;
    case 'compress':
      return <CompressDialog {...props} files={props.state.files} />;
  }
}

function NewDialog({ nodeId, dir, isDir, onClose }: Props & { isDir: boolean }) {
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const valid = isValidName(name);
  const act = useAction(() => nodeApi(nodeId, 'files/create', { path: joinPath(dir, name.trim()), isDir }), {
    success: t('files.created'),
    invalidate: [qk.node(nodeId, 'files')],
    onSuccess: onClose,
  });
  return (
    <FormDialog
      title={isDir ? t('files.newFolder') : t('files.newFile')}
      description={dir}
      pending={act.isPending}
      canSubmit={valid}
      onSubmit={() => act.mutate()}
      onClose={onClose}
    >
      <Field label={t('files.name')} htmlFor="files-new-name" error={touched && !valid ? t('files.nameInvalid') : undefined}>
        <Input
          id="files-new-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={name}
          aria-invalid={touched && !valid}
          placeholder={isDir ? t('files.newFolderPlaceholder') : t('files.newFilePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
        />
      </Field>
    </FormDialog>
  );
}

function RenameDialog({ nodeId, dir, file, onClose }: Props & { file: OpFileInfo }) {
  const [name, setName] = useState(file.name);
  const trimmed = name.trim();
  const valid = isValidName(name);
  const changed = trimmed !== file.name;
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // select the stem (without extension) so typing replaces just the name
    const id = window.setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      const dot = file.isDir ? -1 : file.name.lastIndexOf('.');
      el.focus();
      el.setSelectionRange(0, dot > 0 ? dot : file.name.length);
    }, 0);
    return () => window.clearTimeout(id);
  }, [file]);
  const act = useAction(() => nodeApi(nodeId, 'files/rename', { oldName: file.path, newName: joinPath(dir, trimmed) }), {
    success: t('files.renamed'),
    invalidate: [qk.node(nodeId, 'files')],
    onSuccess: onClose,
  });
  return (
    <FormDialog
      title={t('files.renameTitle')}
      description={file.path}
      pending={act.isPending}
      canSubmit={valid && changed}
      onSubmit={() => act.mutate()}
      onClose={onClose}
    >
      <Field label={t('files.newName')} htmlFor="files-rename" error={!valid ? t('files.nameInvalid') : undefined}>
        <Input
          id="files-rename"
          autoComplete="off"
          spellCheck={false}
          value={name}
          aria-invalid={!valid}
          ref={inputRef}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

function ChmodDialog({ nodeId, file, onClose }: Props & { file: OpFileInfo }) {
  const initial = /^[0-7]{3,4}$/.test(file.mode) ? file.mode.replace(/^0(?=[0-7]{3}$)/, '') : file.isDir ? '755' : '644';
  const [mode, setMode] = useState(initial);
  const [sub, setSub] = useState(false);
  const valid = /^[0-7]{3,4}$/.test(mode);
  const act = useAction(() => nodeApi(nodeId, 'files/mode', { path: file.path, mode, sub: file.isDir && sub }), {
    success: t('files.modeChanged'),
    invalidate: [qk.node(nodeId, 'files')],
    onSuccess: onClose,
  });
  return (
    <FormDialog title={t('files.chmodTitle')} description={file.path} pending={act.isPending} canSubmit={valid} onSubmit={() => act.mutate()} onClose={onClose}>
      <Field label={t('files.mode')} htmlFor="files-mode" hint={t('files.modeHint')} error={!valid ? t('files.modeInvalid') : undefined}>
        <Input
          id="files-mode"
          autoFocus
          autoComplete="off"
          inputMode="numeric"
          maxLength={4}
          className="tabular font-mono"
          value={mode}
          aria-invalid={!valid}
          onChange={(e) => setMode(e.target.value.replace(/\s/g, ''))}
        />
      </Field>
      {file.isDir && (
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="files-mode-sub">{t('files.applySub')}</Label>
          <Switch id="files-mode-sub" checked={sub} onCheckedChange={setSub} />
        </div>
      )}
    </FormDialog>
  );
}

function CompressDialog({ nodeId, dir, files, onClose, onDone }: Props & { files: OpFileInfo[] }) {
  const [type, setType] = useState<CompressType>('tar.gz');
  const [name, setName] = useState(files.length === 1 ? `${files[0]!.name}.tar.gz` : 'archive.tar.gz');
  const valid = isValidName(name);
  const act = useAction(() => nodeApi(nodeId, 'files/compress', { files: files.map((f) => f.path), dst: dir, name: name.trim(), type }), {
    success: t('files.compressed'),
    invalidate: [qk.node(nodeId, 'files')],
    onSuccess: () => {
      onDone?.();
      onClose();
    },
  });
  const changeType = (v: string) => {
    const next = v as CompressType;
    setType(next);
    setName((n) => withArchiveSuffix(n, next));
  };
  return (
    <FormDialog
      title={t('files.compressTitle')}
      description={files.length === 1 ? files[0]!.path : t('files.selected', { count: files.length })}
      pending={act.isPending}
      canSubmit={valid}
      onSubmit={() => act.mutate()}
      onClose={onClose}
    >
      <Field label={t('files.archiveName')} htmlFor="files-archive-name" error={!valid ? t('files.nameInvalid') : undefined}>
        <Input
          id="files-archive-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={name}
          aria-invalid={!valid}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t('files.archiveType')} htmlFor="files-archive-type">
        <Select
          id="files-archive-type"
          value={type}
          onValueChange={changeType}
          options={[
            { value: 'tar.gz', label: 'tar.gz' },
            { value: 'zip', label: 'zip' },
            { value: 'tar', label: 'tar' },
          ]}
        />
      </Field>
    </FormDialog>
  );
}
