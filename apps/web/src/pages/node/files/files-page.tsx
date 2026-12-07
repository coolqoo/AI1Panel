import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Download,
  FileArchive,
  FilePlus,
  FolderOpen,
  FolderPlus,
  HardDrive,
  KeyRound,
  MoreHorizontal,
  PackageOpen,
  Pencil,
  Plus,
  RefreshCw,
  SquarePen,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes, formatDateTime, parentPath, t, type OpFileInfo } from '@ai1panel/shared';
import { nodeApi, nodeUrl, upload } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Panel, SearchInput, Spinner } from '@/components/ops/primitives';
import { FileDialog, type FileDialogState } from './file-dialogs';
import { FileEditorSheet } from './file-editor-sheet';
import { archiveTypeOf, downloadUrl, iconFor, isTextLike, normalizePath, sortEntries, triggerDownload } from './file-utils';

const DEFAULT_PATH = '/';

/* ---------------------------------------------------------------- path bar */

function PathBar({ path, onNavigate }: { path: string; onNavigate: (p: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(path);
  const crumbs = useRef<HTMLDivElement>(null);
  const segments = path.split('/').filter(Boolean);

  // keep the deepest segment visible on narrow screens
  useEffect(() => {
    const el = crumbs.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [path, editing]);

  const startEdit = () => {
    setDraft(path);
    setEditing(true);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setEditing(false);
      onNavigate(normalizePath(draft));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <Input
        autoFocus
        aria-label={t('files.editPath')}
        spellCheck={false}
        autoComplete="off"
        className="h-8 min-w-0 flex-1 font-mono text-meta"
        value={draft}
        placeholder={t('files.pathPlaceholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => setEditing(false)}
        onFocus={(e) => e.currentTarget.select()}
      />
    );
  }

  return (
    <div className="flex h-8 min-w-0 flex-1 items-center rounded-md border border-line bg-inset">
      <div
        ref={crumbs}
        className="flex h-full min-w-0 flex-1 cursor-text items-center overflow-x-auto px-0.5 [scrollbar-width:none]"
        onClick={(e) => e.target === e.currentTarget && startEdit()}
      >
        <Tooltip content={t('files.root')}>
          <Button variant="ghost" size="icon-sm" aria-label={t('files.root')} onClick={() => onNavigate('/')} className={cn(path === '/' && 'text-fg')}>
            <HardDrive />
          </Button>
        </Tooltip>
        {segments.map((seg, i) => {
          const target = `/${segments.slice(0, i + 1).join('/')}`;
          const last = i === segments.length - 1;
          return (
            <span key={target} className="flex shrink-0 items-center">
              <ChevronRight className="size-3.5 text-muted" aria-hidden />
              <Button
                variant="ghost"
                size="sm"
                className={cn('h-7 max-w-[16rem] px-1.5 font-mono text-meta', last && 'text-fg')}
                title={target}
                aria-current={last ? 'page' : undefined}
                onClick={() => onNavigate(target)}
              >
                <span className="truncate">{seg}</span>
              </Button>
            </span>
          );
        })}
        <span className="min-w-6 flex-1 self-stretch" onClick={startEdit} aria-hidden />
      </div>
      <Tooltip content={t('files.editPath')}>
        <Button variant="ghost" size="icon-sm" aria-label={t('files.editPath')} onClick={startEdit} className="mr-0.5">
          <Pencil />
        </Button>
      </Tooltip>
    </div>
  );
}

/* ---------------------------------------------------------------- checkbox */

function Check({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      className="size-4 cursor-pointer align-middle accent-accent"
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = !!indeterminate;
      }}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  );
}

/* ---------------------------------------------------------------- page */

export default function FilesPage() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const path = normalizePath(params.get('path') || DEFAULT_PATH);

  const [showHidden, setShowHidden] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<{ id: number; state: FileDialogState } | null>(null);
  const [editing, setEditing] = useState<OpFileInfo | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const navigate = (p: string) => {
    const next = normalizePath(p);
    if (next === path) return;
    setParams((prev) => {
      const sp = new URLSearchParams(prev);
      sp.set('path', next);
      return sp;
    });
  };

  // a new directory starts with a clean selection and filter
  useEffect(() => {
    setSelected(new Set());
    setSearch('');
  }, [path]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'files', path, showHidden),
    queryFn: () => nodeApi<OpFileInfo>(nodeId, 'files/list', { path, showHidden, page: 1, pageSize: 500 }),
    placeholderData: (prev) => prev,
  });

  const entries = useMemo(() => sortEntries(q.data?.items ?? []), [q.data]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? entries.filter((f) => f.name.toLowerCase().includes(needle)) : entries;
  }, [entries, search]);

  // drop selections that are no longer listed (after delete/rename/refresh)
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const names = new Set(entries.map((e) => e.path));
      const next = new Set([...prev].filter((p) => names.has(p)));
      return next.size === prev.size ? prev : next;
    });
  }, [entries]);

  const selectedItems = useMemo(() => entries.filter((e) => selected.has(e.path)), [entries, selected]);
  const allVisibleSelected = visible.length > 0 && visible.every((f) => selected.has(f.path));
  const someVisibleSelected = visible.some((f) => selected.has(f.path));

  const toggle = (p: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });
  const toggleAll = (on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const f of visible) {
        if (on) next.add(f.path);
        else next.delete(f.path);
      }
      return next;
    });

  const invalidate = [qk.node(nodeId, 'files')];

  const del = useAction((items: OpFileInfo[]) => nodeApi(nodeId, 'files/delete', { items: items.map((f) => ({ path: f.path, isDir: f.isDir })) }), {
    success: t('files.deleted'),
    invalidate,
  });
  const decompress = useAction((f: OpFileInfo) => nodeApi(nodeId, 'files/decompress', { path: f.path, dst: path, type: archiveTypeOf(f.name) ?? 'tar.gz' }), {
    success: t('files.decompressed'),
    invalidate,
  });
  const uploadAct = useAction(
    async (files: File[]) => {
      const form = new FormData();
      form.append('path', path);
      for (const f of files) form.append('file', f, f.name);
      return upload<{ ok: boolean; count?: number }>(nodeUrl(nodeId, 'files/upload'), form);
    },
    { success: (files, r) => t('files.uploaded', { count: r?.count ?? files.length }), invalidate },
  );

  const openDialog = (state: FileDialogState) => setDialog({ id: Date.now(), state });

  const open = (f: OpFileInfo) => {
    if (f.isDir) navigate(f.path);
    else if (isTextLike(f)) setEditing(f);
    else triggerDownload(nodeId, f.path);
  };

  const askDelete = async (items: OpFileInfo[]) => {
    if (!items.length) return;
    const ok = await confirm({
      title: t('common.dangerConfirmTitle'),
      body: items.length === 1 ? t('files.deleteConfirm', { name: items[0]!.name }) : t('files.deleteManyConfirm', { count: items.length }),
      danger: true,
      confirmText: t('common.delete'),
    });
    if (ok) del.mutate(items, { onSuccess: () => setSelected(new Set()) });
  };

  const startUpload = (list: FileList | null | undefined) => {
    const files = list ? Array.from(list) : [];
    if (files.length) uploadAct.mutate(files);
  };

  /* drag & drop onto the panel */
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    startUpload(e.dataTransfer.files);
  };

  const atRoot = path === '/';

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('files.title')}
        actions={
          <>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => {
                startUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <Button size="sm" disabled={uploadAct.isPending} onClick={() => fileInput.current?.click()}>
              {uploadAct.isPending ? <Spinner /> : <Upload />} {t('files.upload')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm">
                  <Plus /> {t('files.newMenu')} <ChevronDown className="text-muted" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem icon={<FilePlus />} onSelect={() => openDialog({ kind: 'new', isDir: false })}>
                  {t('files.newFile')}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<FolderPlus />} onSelect={() => openDialog({ kind: 'new', isDir: true })}>
                  {t('files.newFolder')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip content={t('common.refresh')}>
              <Button size="icon" aria-label={t('common.refresh')} onClick={() => void q.refetch()} disabled={q.isFetching}>
                <RefreshCw className={cn(q.isFetching && 'animate-spin')} />
              </Button>
            </Tooltip>
          </>
        }
      />

      <div className="relative" onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        <Panel>
          {/* path bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
            <div className="flex min-w-0 flex-[1_1_20rem] items-center gap-1.5">
              <Tooltip content={t('files.goUp')}>
                <Button variant="ghost" size="icon" aria-label={t('files.goUp')} disabled={atRoot} onClick={() => navigate(parentPath(path))}>
                  <ArrowUp />
                </Button>
              </Tooltip>
              <PathBar key={path} path={path} onNavigate={navigate} />
            </div>
            <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
              <label className="flex cursor-pointer items-center gap-2 text-body text-muted">
                <Switch checked={showHidden} onCheckedChange={setShowHidden} aria-label={t('files.showHidden')} />
                <span className="whitespace-nowrap">{t('files.showHidden')}</span>
              </label>
              <SearchInput value={search} onChange={setSearch} className="min-w-0 flex-1 sm:w-56 sm:flex-none" />
            </div>
          </div>

          {/* selection bar */}
          {selectedItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-subtle px-4 py-1.5">
              <span className="tabular mr-auto text-body font-medium">{t('files.selected', { count: selectedItems.length })}</span>
              <Button variant="ghost" size="sm" onClick={() => openDialog({ kind: 'compress', files: selectedItems })}>
                <Archive /> {t('files.compress')}
              </Button>
              <Button variant="danger-ghost" size="sm" disabled={del.isPending} onClick={() => void askDelete(selectedItems)}>
                <Trash2 /> {t('files.delete')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                <X /> {t('files.clearSelection')}
              </Button>
            </div>
          )}

          {/* listing */}
          {q.isLoading ? (
            <LoadingRows rows={8} />
          ) : q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : visible.length === 0 ? (
            search.trim() ? (
              <EmptyState title={t('files.noMatch')} />
            ) : (
              <EmptyState icon={<FolderOpen />} title={t('files.emptyDir')} body={t('files.emptyDirHint')} />
            )
          ) : (
            <>
              <Table className={cn(q.isPlaceholderData && 'opacity-60')}>
                <THead>
                  <Tr>
                    <Th className="w-10">
                      <Check checked={allVisibleSelected} indeterminate={!allVisibleSelected && someVisibleSelected} onChange={toggleAll} label={t('files.selectAll')} />
                    </Th>
                    <Th>{t('files.name')}</Th>
                    <Th className="text-right">{t('common.size')}</Th>
                    <Th>{t('files.permissions')}</Th>
                    <Th className="hidden md:table-cell">{t('files.owner')}</Th>
                    <Th className="hidden sm:table-cell">{t('files.modified')}</Th>
                    <Th className="w-px text-right">
                      <span className="sr-only">{t('common.actions')}</span>
                    </Th>
                  </Tr>
                </THead>
                <TBody>
                  {visible.map((f) => {
                    const Icon = iconFor(f);
                    const isSel = selected.has(f.path);
                    const archive = !f.isDir && archiveTypeOf(f.name);
                    return (
                      <Tr key={f.path} className={cn('select-none hover:bg-subtle/60', isSel && 'bg-accent-soft hover:bg-accent-soft')} onDoubleClick={() => open(f)}>
                        <Td>
                          <Check checked={isSel} onChange={(v) => toggle(f.path, v)} label={t('files.selectRow', { name: f.name })} />
                        </Td>
                        <Td className="max-w-[min(44ch,60vw)]">
                          <button
                            type="button"
                            className="group flex min-w-0 max-w-full items-center gap-2 text-left transition-ui"
                            onClick={() => open(f)}
                            onDoubleClick={(e) => e.stopPropagation()}
                            title={f.isSymlink && f.linkPath ? t('files.symlinkTo', { target: f.linkPath }) : f.name}
                          >
                            <Icon className={cn('size-4 shrink-0', f.isDir ? 'text-accent' : 'text-muted')} />
                            <span className={cn('truncate group-hover:text-accent group-hover:underline underline-offset-4', f.isDir && 'font-medium', f.isHidden && 'text-muted')}>
                              {f.name}
                            </span>
                            {f.isSymlink && <Mono className="shrink-0">→</Mono>}
                          </button>
                        </Td>
                        <Td className="tabular whitespace-nowrap text-right text-meta text-muted">{f.isDir ? '–' : formatBytes(f.size)}</Td>
                        <Td>
                          <Mono>{f.mode || '–'}</Mono>
                        </Td>
                        <Td className="hidden whitespace-nowrap text-meta text-muted md:table-cell">
                          {f.user || '–'}:{f.group || '–'}
                        </Td>
                        <Td className="tabular hidden whitespace-nowrap text-meta text-muted sm:table-cell">{formatDateTime(f.modTime)}</Td>
                        <Td className="whitespace-nowrap text-right">
                          <div className="flex items-center justify-end gap-0.5" onDoubleClick={(e) => e.stopPropagation()}>
                            {!f.isDir && (
                              <Tooltip content={t('files.download')}>
                                <Button variant="ghost" size="icon" asChild>
                                  <a href={downloadUrl(nodeId, f.path)} download={f.name} aria-label={t('files.download')}>
                                    <Download />
                                  </a>
                                </Button>
                              </Tooltip>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label={t('common.more')}>
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent>
                                <DropdownMenuItem icon={f.isDir ? <FolderOpen /> : <SquarePen />} onSelect={() => open(f)}>
                                  {f.isDir || !isTextLike(f) ? t('files.open') : t('files.edit')}
                                </DropdownMenuItem>
                                <DropdownMenuItem icon={<Pencil />} onSelect={() => openDialog({ kind: 'rename', file: f })}>
                                  {t('files.rename')}
                                </DropdownMenuItem>
                                <DropdownMenuItem icon={<KeyRound />} onSelect={() => openDialog({ kind: 'chmod', file: f })}>
                                  {t('files.chmod')}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem icon={<FileArchive />} onSelect={() => openDialog({ kind: 'compress', files: [f] })}>
                                  {t('files.compress')}
                                </DropdownMenuItem>
                                {archive && (
                                  <DropdownMenuItem icon={<PackageOpen />} disabled={decompress.isPending} onSelect={() => decompress.mutate(f)}>
                                    {t('files.decompress')}
                                  </DropdownMenuItem>
                                )}
                                {!f.isDir && (
                                  <DropdownMenuItem icon={<Download />} onSelect={() => triggerDownload(nodeId, f.path)}>
                                    {t('files.download')}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem icon={<Trash2 />} danger onSelect={() => void askDelete([f])}>
                                  {t('files.delete')}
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
              <div className="tabular border-t border-line px-4 py-2.5 text-meta text-muted">
                {search.trim() ? `${visible.length} / ${t('files.items', { count: entries.length })}` : t('files.items', { count: entries.length })}
              </div>
            </>
          )}
        </Panel>

        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent-soft">
            <span className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-body font-medium text-accent">
              <Upload className="size-4" /> {t('files.dropHint')}
            </span>
          </div>
        )}
      </div>

      {dialog && (
        <FileDialog key={dialog.id} nodeId={nodeId} dir={path} state={dialog.state} onClose={() => setDialog(null)} onDone={() => setSelected(new Set())} />
      )}
      {editing && <FileEditorSheet key={editing.path} nodeId={nodeId} path={editing.path} name={editing.name} onClose={() => setEditing(null)} />}
    </div>
  );
}
