// The interface's words: everything a component says that is not content ("On this page", "Close", "Book a call").
// One file per area in src/i18n/<words>/, so each area owns its own. A key is "<area>.<name>": t('chrome.skip').
// Another language is a folder beside en/ with the same files; a missing key falls back to English.
import { LOCALES, DEFAULT_LOCALE } from '../site/site.mjs';
import { localeOfAstro } from '../lib/paths';

const files = import.meta.glob<Record<string, string>>('./*/*.json', { eager: true, import: 'default' });

/** { en: { 'chrome.skip': 'Skip to content', ... }, fr: { ... } } */
const dictionaries: Record<string, Record<string, string>> = {};
for (const [file, words] of Object.entries(files)) {
  const [, lang, area] = file.match(/^\.\/([^/]+)\/([^/]+)\.json$/) ?? [];
  if (!lang) continue;
  dictionaries[lang] ??= {};
  for (const [key, text] of Object.entries(words)) dictionaries[lang][`${area}.${key}`] = text;
}
const FALLBACK = dictionaries[DEFAULT_LOCALE.words] ?? {};

export type Vars = Record<string, string | number>;

/** The words for `key` in a dictionary, with {placeholders} filled. An unknown key stops the build: no silent blanks. */
export function t(key: string, vars?: Vars, words: string = DEFAULT_LOCALE.words): string {
  const text = dictionaries[words]?.[key] ?? FALLBACK[key];
  if (text === undefined) throw new Error(`No interface words for "${key}" (src/i18n/${DEFAULT_LOCALE.words}/${key.split('.')[0]}.json)`);
  return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}

/** A `t` for the copy being rendered: `const t = useT(Astro.currentLocale)`. */
export function useT(currentLocale?: string) {
  const words = localeOfAstro(currentLocale).words;
  return (key: string, vars?: Vars) => t(key, vars, words);
}

export { LOCALES, DEFAULT_LOCALE };
