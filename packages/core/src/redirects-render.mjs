// What the build writes from the redirects store (docs/REDIRECTS.md "What the build writes"), as plain text:
//   _redirects        the host's own, fast kind (Netlify and Cloudflare Pages read it; other hosts ignore it)
//   redirects.nginx   two nginx maps a server block uses (`return $ms_redirect_code $ms_redirect_to;`), for a site on nginx
//   a page per path   a small HTML page with a refresh and a canonical link, for a static host that reads neither
// Rules come from buildRules (redirects-store.mjs): chains already followed, loops already left out. Pure.
import { idOf, isIdFrom } from './redirects-store.mjs';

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
 * The nginx maps, keyed on the whole request (`$request_uri`): `$ms_redirect_to` is the new address ("" when there is
 * none) and `$ms_redirect_code` its status (301 unless the rule says another). A path matches with or without its
 * trailing slash and with any query string; an old id such as /?p=123 matches exactly. Include the file inside `http {}`
 * and put this in the server block (docs/REDIRECTS.md): `if ($ms_redirect_to) { return $ms_redirect_code $ms_redirect_to; }`
 */
export function nginxText(rules) {
  const rows = rules.map((r) => {
    const page = !isIdFrom(r.from) && !hasFile(r.from) && r.from !== '/';
    const key = isIdFrom(r.from) ? `~^${reEscape(r.from)}$` : `~^${reEscape(page ? r.from.replace(/\/+$/, '') : r.from)}${page ? '/?' : ''}(\\?.*)?$`;
    return [key, r.to, r.status];
  });
  const block = (name, fallback, line) => `map $request_uri ${name} {\n  default ${fallback};\n${rows.map(line).filter(Boolean).join('\n')}\n}\n`;
  return [
    '# Written by Markstage from src/site/redirects.json: do not edit by hand.',
    '# Include this file inside http {}; docs/REDIRECTS.md shows the line for the server block.',
    block('$ms_redirect_to', '""', ([k, to]) => `  ${quote(k)} ${quote(to, { target: true })};`),
    block('$ms_redirect_code', '301', ([k, , status]) => (status === 301 ? '' : `  ${quote(k)} ${status};`)),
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
