// The built-in redirects store (`redirects: true` in markstage.config, docs/REDIRECTS.md): one JSON file in the site's
// repo, `src/site/redirects.json`:
//   { "redirects": [ { "from": "/old/", "to": "/new/", "status": 301 }, { "from": "/?p=123", "to": "/new/" } ] }
// `from` is a path on the site; `to` a path or a full https:// address; `status` 301 (the default), 302, 303, 307 or 308.
// A `from` of the form /?p=<id>, /?page_id=<id> or /?attachment_id=<id> is an old WordPress address that a path cannot
// say; it is kept and written to the host's files, and left off the Redirects screen. Pure: the build, the server's
// hook and the import read and write the file through these functions. Nothing here touches the disk.
import { badFrom, badTo, keyOf } from './redirects-check.mjs';

export const STATUSES = Object.freeze([301, 302, 303, 307, 308]);
export const DEFAULT_STATUS = 301;
export const ID_KEYS = Object.freeze(['p', 'page_id', 'attachment_id']);
const ID_FROM = /^\/\?(p|page_id|attachment_id)=(\d{1,12})$/;

/** True for an old WordPress address that is an id in the query: /?p=123. */
export const isIdFrom = (from) => ID_FROM.test(String(from ?? ''));
/** {key: 'p', id: '123'} of an id address, else null. */
export function idOf(from) {
  const m = ID_FROM.exec(String(from ?? ''));
  return m ? { key: m[1], id: m[2] } : null;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The same address in the form the store compares by (a path with one trailing slash; an id address as it is). */
export const compareKey = (from, origin = null) => (isIdFrom(from) ? from : keyOf(from, origin));

/**
 * The file's text read: {redirects: [{from, to, status?}], issues: [plain sentence]}. `text` null or empty is an empty
 * list (the file does not exist yet). A row that is not usable is left out and named.
 */
export function parseStore(text, { origin = null } = {}) {
  const issues = [];
  if (text === null || text === undefined || !String(text).trim()) return { redirects: [], issues };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { redirects: [], issues: [`The redirects file is not valid JSON: ${e.message}`] };
  }
  const list = Array.isArray(raw) ? raw : raw?.redirects;
  if (!Array.isArray(list)) return { redirects: [], issues: ['The redirects file must be {"redirects": [{"from": "/old/", "to": "/new/"}]}.'] };
  const out = [];
  const seen = new Map();
  list.forEach((r, i) => {
    const at = `Redirect ${i + 1}`;
    if (!isObj(r) || typeof r.from !== 'string' || typeof r.to !== 'string') return void issues.push(`${at} needs a "from" and a "to" address.`);
    const why = isIdFrom(r.from) ? null : badFrom(r.from);
    if (why) return void issues.push(`${at} (${r.from}): ${why}`);
    const bad = badTo(r.to);
    if (bad) return void issues.push(`${at} (${r.from}): ${bad}`);
    if (r.status !== undefined && !STATUSES.includes(r.status)) return void issues.push(`${at} (${r.from}): the status is one of ${STATUSES.join(', ')}.`);
    const key = compareKey(r.from, origin);
    if (seen.has(key)) return void issues.push(`${r.from} is redirected twice (${out[seen.get(key)].from} and ${r.from}); only the first is kept.`);
    seen.set(key, out.length);
    out.push({ from: r.from, to: r.to, ...(r.status !== undefined && r.status !== DEFAULT_STATUS ? { status: r.status } : {}) });
  });
  return { redirects: out, issues };
}

/** The file's text for a list: pretty-printed, one redirect per line, paths first in order, then the id addresses. */
export function storeText(list) {
  const rank = (r) => (isIdFrom(r.from) ? 1 : 0);
  const sorted = list.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.r.from.localeCompare(b.r.from) || a.i - b.i);
  const rows = sorted.map(({ r }) => `    ${JSON.stringify({ from: r.from, to: r.to, ...(r.status && r.status !== DEFAULT_STATUS ? { status: r.status } : {}) })}`);
  return `{\n  "redirects": [${rows.length ? `\n${rows.join(',\n')}\n  ` : ''}]\n}\n`;
}

/** `list` with `adds` put in: a `from` already there gets its new address (and keeps its status unless one is given), any other is added at the end. */
export function addToStore(list, adds, { origin = null } = {}) {
  const out = list.map((r) => ({ ...r }));
  const row = (from, to, status) => ({ from, to, ...(status && status !== DEFAULT_STATUS ? { status } : {}) });
  for (const a of adds) {
    const key = compareKey(a.from, origin);
    const at = out.findIndex((r) => compareKey(r.from, origin) === key);
    if (at >= 0) out[at] = row(out[at].from, a.to, a.status ?? out[at].status);
    else out.push(row(a.from, a.to, a.status));
  }
  return out;
}

/** `list` without the redirects from these addresses. */
export function removeFromStore(list, froms, { origin = null } = {}) {
  const gone = new Set(froms.map((f) => compareKey(f, origin)));
  return list.filter((r) => !gone.has(compareKey(r.from, origin)));
}

/**
 * The rules a build writes: chains followed to the final address (A → B → C is written A → C, so a visitor makes one
 * hop), and what cannot be written left out and named. Returns {rules: [{from, to, status}], chains: n, loops: [[...]]}.
 * `origin`: the site's own origin, so a full address on the site counts as a path.
 */
export function buildRules(list, { origin = null } = {}) {
  const byKey = new Map();
  for (const r of list) if (!isIdFrom(r.from)) byKey.set(keyOf(r.from, origin), r);
  const rules = [];
  const loops = [];
  let chains = 0;
  for (const r of list) {
    let to = r.to;
    const seen = new Set([compareKey(r.from, origin)]);
    let hops = 0;
    let loop = false;
    while (hops < 50) {
      const k = keyOf(to, origin);
      const next = k === null ? null : byKey.get(k);
      if (!next) break;
      if (seen.has(k)) {
        loop = true;
        break;
      }
      seen.add(k);
      to = next.to;
      hops++;
    }
    if (loop || keyOf(to, origin) === compareKey(r.from, origin)) {
      loops.push([r.from, r.to]);
      continue;
    }
    if (hops) chains++;
    rules.push({ from: r.from, to, status: r.status ?? DEFAULT_STATUS });
  }
  return { rules, chains, loops };
}

/**
 * The redirects of the root copy of a site, written again under the prefix of each copy in `codes` (a site whose copies are
 * the same pages under /en-gb/, say): /old/ to /new/ also gives /en-gb/old/ to /en-gb/new/. A row already written for a copy
 * (its own prefix, or one the site's moves recorded) is kept as it is, a new address on another site is not prefixed, and an
 * old-id address is never spread. `locales` is the site's locales ({list: [{code, prefix}]}).
 */
export function spreadLocales(list, locales, codes) {
  const copies = (locales?.list ?? []).filter((l) => l.prefix && codes.includes(l.code));
  if (!copies.length) return list;
  const prefixed = (p) => (locales.list ?? []).some((l) => l.prefix && (p === l.prefix || p.startsWith(`${l.prefix}/`)));
  const have = new Set(list.map((r) => compareKey(r.from)));
  const out = [...list];
  for (const c of copies) {
    for (const r of list) {
      if (isIdFrom(r.from) || prefixed(r.from)) continue;
      const from = `${c.prefix}${r.from}`;
      if (have.has(compareKey(from))) continue;
      have.add(compareKey(from));
      out.push({ from, to: /^\//.test(r.to) && !prefixed(r.to) ? `${c.prefix}${r.to}` : r.to, ...(r.status ? { status: r.status } : {}) });
    }
  }
  return out;
}
