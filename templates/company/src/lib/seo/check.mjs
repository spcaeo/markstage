// Checks run on the built pages when the build ends. A failure stops the build and lists every problem, so a broken
// hreflang set, a link to nowhere or a page with two h1 never reaches the live site.
//   - every hreflang alternate was built, is indexed, is its own canonical, and lists the page back, with the same set
//   - every internal link points at a built page (a file link at a file that is in the build)
//   - one h1 a page
//   - a title, a description and a canonical on every indexed page
//   - no two indexed pages of one copy share a title
//   - every inline script on a page is allowed by the security policy in public/_headers (when it has one)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localeOf } from './i18n.mjs';
import { readSite } from './scan.mjs';
import { absolute, sitePath } from './urls.mjs';

const setKey = (list) => list.map((a) => `${a.hreflang} ${a.href}`).sort().join('\n');
const hasFileName = (p) => /\.[a-z0-9]{1,8}$/i.test(p.split('/').pop() ?? '');

/** An internal link's address (no query or hash), or null for anything that is not a link into this site. */
export function internalTarget(href) {
  if (!href || href.startsWith('#') || href.startsWith('//')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https?:/i.test(href)) return null; // mailto:, tel:, javascript:
  if (/^https?:/i.test(href)) return sitePath(href)?.replace(/[?#].*$/, '') ?? null;
  return href.startsWith('/') ? href.replace(/[?#].*$/, '') : null;
}

/**
 * The problems in a built site, as plain sentences naming the page. Empty when the site is sound.
 * @param dir the output folder (links to files are looked up in it)
 */
export function checkSite(dir, pages = readSite(dir)) {
  const problems = [];
  const byPath = new Map(pages.map((p) => [p.path, p]));
  const real = pages.filter((p) => !p.redirect);
  const redirected = new Set(pages.filter((p) => p.redirect).map((p) => p.path));

  for (const p of real) {
    if (p.h1 !== 1) problems.push(`${p.path}: ${p.h1} h1 headings (a page has exactly one)`);
    if (!p.indexable) continue;
    if (!p.title) problems.push(`${p.path}: no title`);
    if (!p.description) problems.push(`${p.path}: no description`);
    if (!p.canonical) problems.push(`${p.path}: no canonical link`);
  }

  // titles: the copies of one page share a title by design, so each copy is compared with itself
  const titles = new Map();
  for (const p of real.filter((x) => x.indexable && x.title)) {
    const key = `${localeOf(p.path).code}\n${p.title}`;
    titles.set(key, [...(titles.get(key) ?? []), p.path]);
  }
  for (const [key, paths] of titles) if (paths.length > 1) problems.push(`${paths.join(' and ')} share the title "${key.split('\n')[1]}"`);

  for (const p of real.filter((x) => x.hreflang.length)) {
    const own = absolute(p.path);
    if (!p.hreflang.some((a) => a.href === own)) problems.push(`${p.path}: its hreflang set does not include itself`);
    for (const a of p.hreflang) {
      const to = byPath.get(sitePath(a.href) ?? '');
      if (!to || to.redirect) {
        problems.push(`${p.path}: hreflang ${a.hreflang} names ${a.href}, which was not built`);
        continue;
      }
      if (!to.indexable) problems.push(`${p.path}: hreflang ${a.hreflang} names ${to.path}, which is noindex`);
      else if (to.canonical !== absolute(to.path)) problems.push(`${p.path}: hreflang ${a.hreflang} names ${to.path}, whose canonical is another address`);
      if (!to.hreflang.some((b) => b.href === own)) problems.push(`${p.path}: hreflang ${a.hreflang} names ${to.path}, which does not list ${p.path} back`);
      else if (setKey(to.hreflang) !== setKey(p.hreflang)) problems.push(`${p.path}: ${to.path} carries a different hreflang set`);
    }
  }

  for (const p of real) {
    const seen = new Set();
    for (const href of p.links) {
      const to = internalTarget(href);
      if (to === null || seen.has(to)) continue;
      seen.add(to);
      if (hasFileName(to)) {
        if (!fs.existsSync(path.join(dir, to.slice(1)))) problems.push(`${p.path}: links to ${to}, which is not a file in the build`);
      } else if (!to.endsWith('/')) problems.push(`${p.path}: links to ${to} without the closing "/"`);
      else if (redirected.has(to)) problems.push(`${p.path}: links to ${to}, which only redirects (link to where it leads)`);
      else if (!byPath.has(to)) problems.push(`${p.path}: links to ${to}, which is not a built page`);
    }
  }
  return problems;
}

/**
 * Inline scripts the security policy in `headersText` (the text of public/_headers) would block. With no
 * Content-Security-Policy line there is nothing to check. Each script is named once, with the hash to add.
 */
export function policyProblems(pages, headersText) {
  const line = headersText?.split('\n').find((l) => /^\s*Content-Security-Policy:/i.test(l));
  if (!line) return [];
  const scriptSrc = line.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src ')) ?? line.split(';').map((d) => d.trim()).find((d) => d.startsWith('default-src ')) ?? '';
  const allowed = new Set(scriptSrc.split(/\s+/));
  if (allowed.has("'unsafe-inline'")) return [];
  const problems = [];
  const seen = new Set();
  for (const p of pages.filter((x) => !x.redirect)) {
    for (const h of p.inlineScripts) {
      if (allowed.has(h) || seen.has(h)) continue;
      seen.add(h);
      problems.push(`${p.path}: an inline script is not allowed by the Content-Security-Policy in public/_headers; add ${h} to its script-src (or make the script a file)`);
    }
    if (p.eventHandlers) problems.push(`${p.path}: ${p.eventHandlers} element${p.eventHandlers === 1 ? ' has' : 's have'} an inline event handler (onclick="..."), which the Content-Security-Policy blocks; use addEventListener`);
  }
  return problems;
}

/** An Astro integration: runs the checks when the build ends and stops it on any problem. */
export function checks() {
  let publicDir;
  return {
    name: 'site-checks',
    hooks: {
      'astro:config:done': ({ config }) => {
        publicDir = fileURLToPath(config.publicDir);
      },
      'astro:build:done': ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        const pages = readSite(out);
        const headers = publicDir && fs.existsSync(path.join(publicDir, '_headers')) ? fs.readFileSync(path.join(publicDir, '_headers'), 'utf8') : '';
        const problems = [...checkSite(out, pages), ...policyProblems(pages, headers)];
        if (problems.length) throw new Error(`The built site has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n- ${problems.join('\n- ')}`);
        logger.info(`checked ${pages.length} pages: hreflang, links, headings, titles, inline scripts`);
      },
    },
  };
}
