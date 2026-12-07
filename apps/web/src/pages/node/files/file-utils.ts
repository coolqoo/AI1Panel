import { File, FileArchive, FileCode, FileText, Folder, type LucideIcon } from 'lucide-react';
import type { OpFileInfo } from '@ai1panel/shared';
import { nodeUrl } from '@/lib/api';

export type ArchiveType = 'zip' | 'tar.gz' | 'tar' | 'gz';
export type CompressType = 'tar.gz' | 'zip' | 'tar';

const ARCHIVE_EXT = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'zst']);
const CODE_EXT = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'yml', 'yaml', 'sh', 'bash', 'zsh', 'py', 'go', 'rs', 'java', 'kt',
  'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'rb', 'lua', 'pl', 'sql', 'xml', 'html', 'htm', 'css', 'scss', 'less', 'vue',
  'svelte', 'conf', 'toml', 'ini', 'env', 'properties', 'cnf', 'service', 'dockerfile', 'tf', 'gradle', 'mk',
]);
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'rst', 'cfg', 'lock', 'pem', 'crt', 'key', 'pub', 'list', 'sum', 'mod', 'out', 'err']);

/** Lower-cased extension without the dot; '' for dotfiles and names without one. */
export function extOf(name: string): string {
  const n = name.toLowerCase();
  const i = n.lastIndexOf('.');
  return i > 0 ? n.slice(i + 1) : '';
}

export function iconFor(f: Pick<OpFileInfo, 'name' | 'isDir'>): LucideIcon {
  if (f.isDir) return Folder;
  const ext = extOf(f.name);
  if (ARCHIVE_EXT.has(ext)) return FileArchive;
  if (CODE_EXT.has(ext)) return FileCode;
  if (TEXT_EXT.has(ext) || !ext) return FileText;
  return File;
}

/** Whether the file should open in the editor rather than download. */
export function isTextLike(f: Pick<OpFileInfo, 'name' | 'isDir' | 'mimeType'>): boolean {
  if (f.isDir) return false;
  const mime = (f.mimeType || '').toLowerCase();
  if (mime.startsWith('text/') || /json|xml|yaml|javascript|x-sh|x-empty|toml/.test(mime)) return true;
  if (mime && /^(image|video|audio|font)\//.test(mime)) return false;
  const ext = extOf(f.name);
  // dotfiles and extension-less files (hosts, Dockerfile, .bashrc) are usually config text
  return !ext || CODE_EXT.has(ext) || TEXT_EXT.has(ext);
}

export function archiveTypeOf(name: string): ArchiveType | null {
  const n = name.toLowerCase();
  if (n.endsWith('.zip')) return 'zip';
  if (n.endsWith('.tar.gz') || n.endsWith('.tgz')) return 'tar.gz';
  if (n.endsWith('.tar')) return 'tar';
  if (n.endsWith('.gz')) return 'gz';
  return null;
}

const COMPRESS_SUFFIX = /\.(tar\.gz|tgz|zip|tar)$/i;

/** Swap the archive suffix of `name` to match `type`. */
export function withArchiveSuffix(name: string, type: CompressType): string {
  const base = name.replace(COMPRESS_SUFFIX, '');
  return `${base}.${type}`;
}

/** Normalise a user-entered path: absolute, single slashes, no trailing slash. */
export function normalizePath(p: string | null | undefined): string {
  const raw = (p ?? '').trim();
  if (!raw) return '/';
  const collapsed = `/${raw}`.replace(/\/+/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/$/, '') : '/';
}

export function isValidName(name: string): boolean {
  const n = name.trim();
  return n.length > 0 && !n.includes('/') && n !== '.' && n !== '..';
}

export function downloadUrl(nodeId: number, path: string): string {
  return nodeUrl(nodeId, `files/download?path=${encodeURIComponent(path)}`);
}

export function triggerDownload(nodeId: number, path: string): void {
  const a = document.createElement('a');
  a.href = downloadUrl(nodeId, path);
  a.download = path.split('/').pop() || '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Directories first, then natural name order. */
export function sortEntries(items: OpFileInfo[]): OpFileInfo[] {
  return [...items].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}
