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
const CODE = ['code', 'type', 'headercode', 'httpcode', 'statuscode', 'redirecttype', 'redirectiontype'];
const STATE = ['status', 'enabled', 'state', 'active'];
const REGEX = ['regex', 'isregex'];
const MATCH = ['comparison', 'match', 'matchtype'];
/** A "gone" answer: the page was taken away, there is no new address. A redirects store holds redirects only. */
const GONE = { 410: 'gone', 451: 'unavailable for legal reasons' };
/** What the type or code cell of a row may hold besides a number: the word Redirection puts in its own "type" column. */
const PLAIN_TYPE = /^(url|redirect|redirection|redirects)$/i;

/**
 * The HTTP status in a type or code cell: 301, "301", "REDIRECT_301" (a WPGraphQL export), "301 Moved Permanently".
 * null when the cell holds no three-digit status.
 */
export function statusIn(cell) {
  const m = /(?<![0-9])([1-5][0-9]{2})(?![0-9])/.exec(String(cell ?? ''));
  return m ? Number(m[1]) : null;
}

const COMPARED = /^(exact|contains|start|end|regex):(.*)$/i;

/**
 * Rank Math keeps its sources as a PHP-serialized list: a:1:{i:0;a:3:{s:7:"pattern";s:4:"/old";s:10:"comparison";s:5:"exact";…}}.
 * Also read: a JSON list, and "COMPARISON:pattern" parts joined by " ; " (a CSV built from WPGraphQL's Rank Math fields).
 * Returns [{pattern, comparison}], or the plain text as one exact source when it is none of these.
 */
export function phpSources(value) {
  const v = String(value ?? '').trim();
  if (/^[[{]/.test(v)) {
    // a JSON list (a WPGraphQL export): ["/old"], or [{"pattern":"/old","comparison":"exact"}]
    try {
      const doc = JSON.parse(v);
      const list = (Array.isArray(doc) ? doc : [doc]).map((x) => (typeof x === 'string' ? { pattern: x, comparison: 'exact' } : { pattern: String(x?.pattern ?? x?.url ?? x?.source ?? ''), comparison: String(x?.comparison ?? x?.match ?? 'exact').toLowerCase() }));
      if (list.length) return list;
    } catch {
      // not JSON after all: read it as a plain address
    }
  }
  // a CSV built from WPGraphQL's Rank Math fields: "EXACT:old-path/" or several joined by " ; " (COMPARISON:pattern,
  // the comparison one of Rank Math's: EXACT, CONTAINS, START, END, REGEX; the pattern usually has no leading slash)
  if (COMPARED.test(v)) {
    return v
      .split(/\s+;\s+/)
      .map((part) => COMPARED.exec(part.trim()))
      .filter(Boolean)
      .map((m) => ({ pattern: m[2].trim(), comparison: m[1].toLowerCase() }));
  }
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
  const [s, t, st, rx, mt] = [SOURCE, TARGET, STATE, REGEX, MATCH].map(col);
  // the type or code may sit in more than one column (Redirection has "code": 301 and "type": url)
  const codeCols = header.flatMap((h, i) => (CODE.includes(h) ? [i] : []));
  if (s < 0 || t < 0) return { redirects: [], skipped: [], issues: [`The file's first row names no old-address column and new-address column (it has: ${rows[0].join(', ')}). Rank Math, Redirection and a WPGraphQL export have "source" (or "sources") and "target" or "destination" (docs/REDIRECTS.md, "Importing redirects").`] };
  const redirects = [];
  const skipped = [];
  rows.slice(1).forEach((r, n) => {
    const row = n + 2;
    const sources = phpSources(r[s]);
    const target = String(r[t] ?? '').trim();
    if (!sources.length || !sources[0].pattern) return void skipped.push({ row, from: String(r[s] ?? ''), why: 'It has no old address.' });
    const state = st >= 0 ? norm(r[st]) : '';
    if (['disabled', 'inactive', 'deactivated', 'trash', 'trashed', '0', 'false'].includes(state)) return void skipped.push({ row, from: sources[0].pattern, why: 'It is switched off in the plugin.' });
    if (rx >= 0 && ['1', 'true', 'yes'].includes(norm(r[rx]))) return void skipped.push({ row, from: sources[0].pattern, why: 'It is a pattern (a regular expression), which a list of addresses cannot say.' });
    const cells = codeCols.map((i) => String(r[i] ?? '').trim()).filter(Boolean);
    const found = cells.map(statusIn).find((n) => n !== null);
    if (found === undefined && cells.some((x) => !PLAIN_TYPE.test(x))) return void skipped.push({ row, from: sources[0].pattern, why: `Its type is ${cells[0]}, which is not a redirect.` });
    const status = found ?? 301;
    if (GONE[status]) return void skipped.push({ row, from: sources[0].pattern, gone: status, why: `It is a ${status} (${GONE[status]}): the page was taken away, not moved. The redirects store holds redirects only, so it is not imported; answer it with a ${status} on the host.` });
    if (!STATUSES.includes(status)) return void skipped.push({ row, from: sources[0].pattern, why: `Its type is ${status}, not a redirect Markstage stores (${STATUSES.join(', ')}).` });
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
