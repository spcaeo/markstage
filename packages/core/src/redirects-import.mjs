// Redirects brought in from outside (docs/REDIRECTS.md "Importing redirects"): a CSV exported from the Rank Math or
// Redirection plugin of a WordPress site (their redirects live in a database table, so a WordPress export file has none),
// and the old-id list the WordPress importer writes (markstage/import/<source>.json: /?p=123 → the new address).
// The result is {redirects, skipped: [{row, from, why}]}: every row that is not a plain old path → new address is named,
// never dropped silently. Pure; the caller adds the rows to the store.
import { ID_KEYS, STATUSES } from './redirects-store.mjs';
import { badFrom, badTo } from './redirects-check.mjs';

/** The rows of a CSV (comma, semicolon or tab; quotes; a quote doubled inside quotes; a newline inside quotes). */
export function parseCsv(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (cell += '"', i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9]+/g, '');
const SOURCE = ['source', 'sources', 'sourceurl', 'urlfrom', 'from', 'oldurl', 'olduri', 'url', 'requesturl'];
const TARGET = ['target', 'destination', 'destinationurl', 'urlto', 'to', 'newurl', 'redirectto', 'actiondata'];
const CODE = ['code', 'type', 'headercode', 'httpcode', 'statuscode', 'redirecttype'];
const STATE = ['status', 'enabled', 'state', 'active'];
const REGEX = ['regex', 'isregex'];
const MATCH = ['comparison', 'match', 'matchtype'];

/**
 * Rank Math keeps its sources as a PHP-serialized list: a:1:{i:0;a:3:{s:7:"pattern";s:4:"/old";s:10:"comparison";s:5:"exact";…}}.
 * Returns [{pattern, comparison}], or the plain text as one exact source when it is not serialized.
 */
export function phpSources(value) {
  const v = String(value ?? '').trim();
  if (!v.startsWith('a:')) return [{ pattern: v, comparison: 'exact' }];
  const out = [];
  for (const m of v.matchAll(/s:\d+:"pattern";s:\d+:"((?:[^"\\]|\\.)*)";(?:s:\d+:"comparison";s:\d+:"([a-z]*)";)?/g)) out.push({ pattern: m[1], comparison: m[2] || 'exact' });
  return out;
}

/** The path of an address (a full address on `origin`, or a path); null when it is another site's or not an address. */
function pathOf(value, origin) {
  let s = String(value ?? '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (origin && u.origin !== origin) return null;
      s = `${u.pathname}${u.search}`;
    } catch {
      return null;
    }
  }
  if (!s.startsWith('/')) s = `/${s}`;
  // accents and other letters go in encoded (the Redirects screen's rule)
  return s.replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c));
}

/**
 * A CSV export of Rank Math or the Redirection plugin. `origin`: the site's own origin (a source or a target on it is a
 * path). Only an exact, plain old path becomes a redirect; a pattern (a regular expression, "starts with", "contains"),
 * a disabled row, a source with a query and a target that is not an address are named in `skipped`.
 */
export function importCsv(text, { origin = null } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { redirects: [], skipped: [], issues: ['The file has no rows under its header.'] };
  const header = rows[0].map(norm);
  const col = (names) => header.findIndex((h) => names.includes(h));
  const [s, t, c, st, rx, mt] = [SOURCE, TARGET, CODE, STATE, REGEX, MATCH].map(col);
  if (s < 0 || t < 0) return { redirects: [], skipped: [], issues: [`The file's first row names no old-address column and new-address column (it has: ${rows[0].join(', ')}). Rank Math and Redirection export "source" and "target" or "destination".`] };
  const redirects = [];
  const skipped = [];
  rows.slice(1).forEach((r, n) => {
    const row = n + 2;
    const sources = phpSources(r[s]);
    const target = String(r[t] ?? '').trim();
    if (!sources.length || !sources[0].pattern) return void skipped.push({ row, from: String(r[s] ?? ''), why: 'It has no old address.' });
    const state = st >= 0 ? norm(r[st]) : '';
    if (['disabled', 'inactive', 'trash', 'trashed', '0', 'false'].includes(state)) return void skipped.push({ row, from: sources[0].pattern, why: 'It is switched off in the plugin.' });
    if (rx >= 0 && ['1', 'true', 'yes'].includes(norm(r[rx]))) return void skipped.push({ row, from: sources[0].pattern, why: 'It is a pattern (a regular expression), which a list of addresses cannot say.' });
    const code = c >= 0 ? Number(String(r[c] ?? '').trim()) : 301;
    const status = Number.isInteger(code) && STATUSES.includes(code) ? code : 301;
    if (c >= 0 && String(r[c] ?? '').trim() && !(code >= 300 && code < 400)) return void skipped.push({ row, from: sources[0].pattern, why: `Its type is ${r[c]}, not a redirect (a 410 or a 451 says the page is gone).` });
    for (const src of sources) {
      const comparison = (mt >= 0 && norm(r[mt])) || src.comparison;
      if (comparison && comparison !== 'exact') {
        skipped.push({ row, from: src.pattern, why: `It matches “${comparison}”, a pattern, which a list of addresses cannot say.` });
        continue;
      }
      const from = pathOf(src.pattern, origin);
      const to = /^https?:\/\//i.test(target) ? (origin && new URL(target, origin).origin === origin ? pathOf(target, origin) : target) : pathOf(target, origin);
      if (from === null) skipped.push({ row, from: src.pattern, why: 'The old address is on another site.' });
      else if (badFrom(from)) skipped.push({ row, from, why: badFrom(from) });
      else if (!to || badTo(to)) skipped.push({ row, from, why: `The new address is not usable: ${badTo(to ?? '') ?? 'it is empty.'}` });
      else redirects.push({ from, to, ...(status !== 301 ? { status } : {}) });
    }
  });
  return { redirects, skipped, issues: [] };
}

/**
 * The old-id list the WordPress importer writes (markstage/import/<source>.json: `{ids: {p: {"12": "/new/"}, page_id: {…}}}`,
 * and `paths` when the site had no hook): /?p=12 and the like → the new address.
 */
export function importIds(doc) {
  const redirects = [];
  const skipped = [];
  const ids = doc?.ids && typeof doc.ids === 'object' ? doc.ids : {};
  for (const key of ID_KEYS) {
    for (const [id, to] of Object.entries(ids[key] ?? {})) {
      if (!/^\d{1,12}$/.test(id)) skipped.push({ row: `${key}=${id}`, from: `/?${key}=${id}`, why: 'The id is not a number.' });
      else if (typeof to !== 'string' || badTo(to)) skipped.push({ row: `${key}=${id}`, from: `/?${key}=${id}`, why: 'The new address is not usable.' });
      else redirects.push({ from: `/?${key}=${id}`, to });
    }
  }
  for (const [from, to] of Object.entries(doc?.paths && typeof doc.paths === 'object' ? doc.paths : {})) {
    if (badFrom(from) || typeof to !== 'string' || badTo(to)) skipped.push({ row: from, from, why: 'Not a usable old path and new address.' });
    else redirects.push({ from, to });
  }
  return { redirects, skipped, issues: Object.keys(ids).length || doc?.paths ? [] : ['The file holds no old ids and no paths.'] };
}
