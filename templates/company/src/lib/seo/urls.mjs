// Addresses for the head, the sitemaps and the checks. Plain JavaScript (the build integrations read it too).
import { SITE } from '../../site/site.mjs';

/** The full address of a site path on this build's host. */
export const absolute = (path) => new URL(path, SITE).href;

/** The site path of a full address on this site, else null: 'https://host/a/?x=1#y' -> '/a/'. */
export function sitePath(href) {
  try {
    const u = new URL(href, SITE);
    return u.origin === new URL(SITE).origin ? u.pathname : null;
  } catch {
    return null;
  }
}

/** A path with exactly one trailing slash unless it names a file ('/a' -> '/a/', '/a.xml' stays). */
export const withSlash = (path) => (/\.[a-z0-9]+$/i.test(path) || path.endsWith('/') ? path : `${path}/`);

/** The page a built file is: 'guides/index.html' -> '/guides/', 'index.html' -> '/', '404.html' -> '/404/'. */
export function pageOfFile(rel) {
  const p = `/${rel.replace(/\\/g, '/')}`.replace(/\/index\.html$/, '/').replace(/\.html$/, '/');
  return p;
}

/** Text with the entities a page's own markup uses turned back into characters. */
export function decodeEntities(s = '') {
  return s
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Text safe inside XML and HTML. */
export const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
