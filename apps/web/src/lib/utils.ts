import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Teach tailwind-merge the custom type scale so `text-meta` (size) and
// `text-fg` (colour) are not treated as conflicting classes.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['meta', 'body', 'title', 'display'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function relativeTime(iso: string | null | undefined, t: (k: string, p?: Record<string, number>) => string): string {
  if (!iso) return '';
  const diff = Math.max(0, Date.now() - Date.parse(iso));
  const s = Math.floor(diff / 1000);
  if (s < 10) return t('common.justNow');
  if (s < 60) return t('common.secondsAgo', { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('common.minutesAgo', { n: m });
  const h = Math.floor(m / 60);
  return t('common.hoursAgo', { n: h });
}
