import { daysUntil, t } from '@ai1panel/shared';
import type { Tone } from '@/components/ops/primitives';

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
  if (days === 0) return { days, tone: 'warn', text: t('websites.ssl.withinDay') };
  return { days, tone: days <= 15 ? 'warn' : 'ok', text: t('common.daysLeft', { n: days }) };
}
