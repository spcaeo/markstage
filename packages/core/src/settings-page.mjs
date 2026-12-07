// The site's settings as a real page (docs/SETTINGS-PAGE.md): `settings: { collection, entry, page, parts }` in
// markstage.config names one JSON entry that holds what every page shares (the header, the footer, the pop-ups), the
// page of the site that shows them, and the parts of the entry a person edits there. The editor opens that entry on
// that page; a part is edited where it stands, and the panel shows the part's fields from the entry's schema.
//
//   settings: {
//     collection: 'settings',   // a JSON collection
//     entry: 'site',            // its entry (the file name without .json)
//     page: '/',                // a page that shows the parts; default '/'
//     parts: { header: 'Header', footer: 'Footer', popups: 'Pop-ups' },   // top-level keys of the entry, and their names
//   }                                                                      // (or a list of keys: the names are made from them)
//
// The parts are the allow-list: the editor takes a field from that page only when its path is inside one of them (and
// is not one of the keys that never come from a page), so a page that sends a path of another key changes nothing. The
// entry's other keys are untouched.

const ENTRY = /^[a-z0-9][a-z0-9-]{0,99}$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,59}$/;
/** Keys a page never names for the editor (editor/src/pages/frame-fields.ts keeps the same list): they change through their own screens. */
export const NEVER_FROM_A_PAGE = new Set(['codeInjection', 'draft', 'publishAt', 'protected', 'seo', 'author', 'authors', '_lock', '__proto__', 'prototype', 'constructor']);

const words = (key) => {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : key;
};

/**
 * Checks `raw` (the config's `settings`) and returns { collection, entry, page, parts: [{ key, label }] }, or null when
 * the site has none. `fail(message)` throws the config's own error.
 * @param {any} raw
 * @param {{ collections: { id: string, format: string }[], fail: (message: string) => never }} ctx
 */
export function settingsConfigOf(raw, { collections, fail }) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('settings must be { collection, entry, page, parts }.');
  const c = collections.find((x) => x.id === raw.collection);
  if (!c) fail(`settings.collection ${JSON.stringify(raw.collection)} is not a collection of this site.`);
  if (c.format !== 'json') fail(`settings.collection "${c.id}" must be a JSON collection (format: 'json').`);
  if (typeof raw.entry !== 'string' || !ENTRY.test(raw.entry)) fail(`settings.entry must be the name of an entry of "${c.id}" (lower-case letters, digits and "-"): ${JSON.stringify(raw.entry)}.`);
  const page = raw.page === undefined ? '/' : raw.page;
  if (typeof page !== 'string' || !page.startsWith('/') || page.startsWith('//') || /[\s\\]|\.\.(\/|$)/.test(page)) fail(`settings.page must be a path of the site, such as "/": ${JSON.stringify(page)}.`);
  const list = Array.isArray(raw.parts) ? raw.parts.map((k) => [k, undefined]) : raw.parts && typeof raw.parts === 'object' ? Object.entries(raw.parts) : [];
  if (!list.length) fail('settings.parts must name the parts of the entry a person edits: { header: "Header", footer: "Footer" } or ["header", "footer"].');
  const seen = new Set();
  const parts = list.map(([key, label]) => {
    if (typeof key !== 'string' || !KEY.test(key)) fail(`settings.parts: ${JSON.stringify(key)} is not a key of the entry (a top-level name such as "header").`);
    if (NEVER_FROM_A_PAGE.has(key)) fail(`settings.parts: "${key}" is never edited from a page (it has its own screen).`);
    if (seen.has(key)) fail(`settings.parts: "${key}" is named twice.`);
    seen.add(key);
    if (label !== undefined && (typeof label !== 'string' || !label.trim())) fail(`settings.parts.${key} must be a name, such as "Header".`);
    return { key, label: label?.trim() || words(key) };
  });
  return { collection: c.id, entry: raw.entry, page, parts };
}

/** What the browser needs of it: { settings } or nothing. */
export const settingsClientConfig = (cfg) => (cfg.settings ? { settings: { collection: cfg.settings.collection, entry: cfg.settings.entry, page: cfg.settings.page, parts: cfg.settings.parts } } : {});
