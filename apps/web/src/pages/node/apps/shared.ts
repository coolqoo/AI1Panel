import { useEffect, useState } from 'react';
import type { Tone } from '@/components/ops/primitives';

/** Value that settles `ms` after the last change (for search inputs). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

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
