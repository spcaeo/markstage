// What the build writes from the redirects store (docs/REDIRECTS.md "What the build writes"), as plain text:
//   _redirects        the host's own, fast kind (Netlify and Cloudflare Pages read it; other hosts ignore it)
//   redirects.nginx   nginx maps a server block uses (NGINX_SERVER_LINES: one literal `return` per status), for a site on nginx
//   a page per path   a small HTML page with a refresh and a canonical link, for a static host that reads neither
// Rules come from buildRules (redirects-store.mjs): chains already followed, loops already left out. Pure.
import { STATUSES, idOf, isIdFrom } from './redirects-store.mjs';

const hasFile = (p) => /\.[a-z0-9]{1,8}$/i.test(p.split('/').pop() ?? '');
/** An old path as the files write it: a page-like path in both forms ("/old/" and "/old"), a file's path as it is. */
function forms(from) {
  if (hasFile(from) || from === '/') return [from];
  const slashed = from.endsWith('/') ? from : `${from}/`;
  return [slashed, slashed.slice(0, -1)];
}

/** The text of the `_redirects` file. */
export function netlifyText(rules) {
  const rows = [];
  for (const r of rules) {
    const id = idOf(r.from);
    if (id) rows.push([`/ ${id.key}=${id.id}`, r.to, r.status]);
    else for (const f of forms(r.from)) rows.push([f, r.to, r.status]);
  }
  const width = Math.max(0, ...rows.map((r) => r[0].length)) + 2;
  return `${rows.map(([f, to, status]) => `${f.padEnd(width)}${to} ${status}`).join('\n')}${rows.length ? '\n' : ''}`;
}

// a nginx string: \ and " escaped; a $ in a new address is written %24 (nginx would read it as a variable)
const quote = (s, { target = false } = {}) => `"${(target ? String(s).replace(/[$]/g, '%24') : String(s)).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The lines for the site's `server {}` block, as docs/REDIRECTS.md shows them: one per status a rule can have. nginx
 * takes only a literal status in `return` (a `return $code $to;` line stops nginx from starting), so each status has its
 * own map, and a request matches at most one of them.
 */
export const NGINX_SERVER_LINES = STATUSES.map((s) => `if ($ms_redirect_${s}) { return ${s} $ms_redirect_${s}; }`).join('\n');

/**
 * The nginx maps, keyed on the whole request (`$request_uri`). `$ms_redirect_<status>` (301, 302, 303, 307, 308) is the
 * new address of a rule with that status, "" otherwise; every status has its map, so the server-block lines never change
 * when the rules do. `$ms_redirect_to` is the new address whatever its status, for a site that writes its own `return`.
 * A path matches with or without its trailing slash and with any query string; an old id such as /?p=123 matches
 * exactly. Include the file inside `http {}` and put NGINX_SERVER_LINES in the server block (docs/REDIRECTS.md).
 */
export function nginxText(rules) {
  const rows = rules.map((r) => {
    const page = !isIdFrom(r.from) && !hasFile(r.from) && r.from !== '/';
    const key = isIdFrom(r.from) ? `~^${reEscape(r.from)}$` : `~^${reEscape(page ? r.from.replace(/\/+$/, '') : r.from)}${page ? '/?' : ''}(\\?.*)?$`;
    return [key, r.to, r.status ?? 301];
  });
  const block = (name, only) => {
    const lines = rows.filter(([, , status]) => only === undefined || status === only).map(([k, to]) => `  ${quote(k)} ${quote(to, { target: true })};`);
    return `map $request_uri ${name} {\n  default "";\n${lines.map((l) => `${l}\n`).join('')}}\n`;
  };
  return [
    '# Written by Markstage from src/site/redirects.json: do not edit by hand.',
    '# Include this file inside http {}; put these lines in the site\'s server {} (docs/REDIRECTS.md):',
    ...NGINX_SERVER_LINES.split('\n').map((l) => `#   ${l}`),
    block('$ms_redirect_to'),
    ...STATUSES.map((s) => block(`$ms_redirect_${s}`, s)),
  ].join('\n');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A page that sends the visitor on: a refresh, a canonical link to the new address, and a plain link. */
export function refreshPage({ to, siteUrl }) {
  const target = /^https?:\/\//i.test(to) ? to : `${String(siteUrl).replace(/\/+$/, '')}${to}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Redirecting to ${esc(target)}</title><meta name="robots" content="noindex"><link rel="canonical" href="${esc(target)}"><meta http-equiv="refresh" content="0; url=${esc(target)}"></head><body><p>This page has moved to <a href="${esc(target)}">${esc(target)}</a>.</p></body></html>\n`;
}

/** The file a refresh page for `from` is written at ("/old/" -> "old/index.html"), or null for an id address, a file or the home page. */
export function refreshFile(from) {
  if (isIdFrom(from) || hasFile(from) || from === '/') return null;
  const clean = from.replace(/^\/+|\/+$/g, '');
  return clean ? `${clean}/index.html` : null;
}
