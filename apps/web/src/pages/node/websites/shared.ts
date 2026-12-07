import { useEffect, useState } from 'react';
import { daysUntil, t } from '@ai1panel/shared';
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

/** Translate `prefix.value`, falling back to the raw value when unknown. */
export function labelOr(prefix: string, value: string): string {
  if (!value) return '–';
  const key = `${prefix}.${value}`;
  const out = t(key);
  return out === key ? value : out;
}

export interface Expiry {
  days: number | null;
  tone: Tone;
  text: string;
}

/** Remaining-days summary for a certificate expiry date. */
export function expiryInfo(iso: string | null | undefined): Expiry {
  const days = daysUntil(iso);
  if (days === null) return { days, tone: 'idle', text: t('websites.noSsl') };
  if (days < 0) return { days, tone: 'danger', text: t('common.expired') };
  return { days, tone: days <= 15 ? 'warn' : 'ok', text: t('common.daysLeft', { n: days }) };
}
