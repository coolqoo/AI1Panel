import type { Tone } from '@/components/ops/primitives';

const DANGER = new Set(['Error', 'UpgradeErr', 'DownloadErr']);

export function appTone(status: string): Tone {
  if (status === 'Running') return 'ok';
  if (status === 'Stopped') return 'idle';
  if (DANGER.has(status) || /err/i.test(status)) return 'danger';
  if (/ing$/i.test(status)) return 'warn';
  return 'idle';
}

export function isTransient(status: string): boolean {
  return status !== 'Running' && /ing$/i.test(status);
}
