// The Footer part's draft: the file's `footer` (core's head-footer.mjs) as a switch and text fields per part, and the
// words per locale, and back to only what differs from the defaults (no DOM: tested alone).
import type { HeadDoc, Raw } from './doc';

export interface FooterField {
  label: string;
  hint: string;
  max: number;
}
/** What the server sends for the Footer part: each part's words (by part, then word), their defaults, the locales. */
export interface FooterMeta {
  fields: Record<string, Record<string, FooterField>>;
  defaults: Record<string, Record<string, unknown>>;
  locales: { code: string; label: string; default: boolean }[];
}
export interface FooterDraft {
  /** each part's switch and its words, filled in with the defaults */
  parts: Record<string, { enabled: boolean; words: Record<string, string> }>;
  /** by locale code, then part, then word: the words typed for that locale ('' is the main words) */
  translations: Record<string, Record<string, Record<string, string>>>;
}

export const footerDraftOf = (doc: HeadDoc): FooterDraft => {
  const meta = doc.footer;
  const f = (doc.head?.footer ?? {}) as Record<string, Record<string, unknown>>;
  const parts: FooterDraft['parts'] = {};
  for (const [part, fields] of Object.entries(meta?.fields ?? {})) {
    const now = { ...(meta?.defaults[part] ?? {}), ...(f[part] ?? {}) };
    parts[part] = { enabled: now.enabled !== false, words: Object.fromEntries(Object.keys(fields).map((k) => [k, String(now[k] ?? '')])) };
  }
  const given = (f.translations ?? {}) as Record<string, Record<string, Record<string, string>>>;
  const translations: FooterDraft['translations'] = {};
  for (const l of (meta?.locales ?? []).filter((x) => !x.default)) {
    translations[l.code] = Object.fromEntries(Object.entries(meta?.fields ?? {}).map(([part, fields]) => [part, Object.fromEntries(Object.keys(fields).map((k) => [k, given[l.code]?.[part]?.[k] ?? '']))]));
  }
  return { parts, translations };
};

/** The file's `footer` for a draft: a part only when it is off or its words are not the defaults; null when nothing is. */
export function footerRaw(d: FooterDraft, defaults: FooterMeta['defaults']): Raw | null {
  const out: Raw = {};
  for (const [part, p] of Object.entries(d.parts)) {
    const o: Raw = {};
    if (!p.enabled) o.enabled = false;
    for (const [k, v] of Object.entries(p.words)) {
      const t = v.replace(/\s+/g, ' ').trim();
      if (t && t !== defaults[part]?.[k]) o[k] = t;
    }
    if (Object.keys(o).length) out[part] = o;
  }
  const translations: Raw = {};
  for (const [code, parts] of Object.entries(d.translations)) {
    const t: Raw = {};
    for (const [part, words] of Object.entries(parts)) {
      const o: Raw = {};
      for (const [k, v] of Object.entries(words)) if (v.trim()) o[k] = v.replace(/\s+/g, ' ').trim();
      if (Object.keys(o).length) t[part] = o;
    }
    if (Object.keys(t).length) translations[code] = t;
  }
  if (Object.keys(translations).length) out.translations = translations;
  return Object.keys(out).length ? out : null;
}
