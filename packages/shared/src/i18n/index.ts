import { zhCN } from './zh-CN';

export type Dictionary = typeof zhCN;

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type TranslationKey = Leaves<Dictionary>;
export type Locale = 'zh-CN';

const dictionaries: Record<Locale, Dictionary> = { 'zh-CN': zhCN };
let current: Locale = 'zh-CN';

export function setLocale(locale: Locale): void {
  current = locale;
}

export function getLocale(): Locale {
  return current;
}

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Translate a key. Accepts arbitrary strings too (e.g. zod issue messages that
 * carry an i18n key); unknown keys are returned verbatim.
 */
export function t(key: TranslationKey | (string & {}), params?: Record<string, string | number>): string {
  const template = lookup(dictionaries[current], key) ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in params ? String(params[name]) : `{${name}}`));
}

export { zhCN };
