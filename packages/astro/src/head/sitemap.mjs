// sitemap.xml from the built pages (docs/HEAD-KIT.md "Sitemap and robots.txt"). The rule is the one the head kit already
// applies everywhere: a page is listed when it is live (a page that is not live is dropped before this runs), is not
// noindex, not the 404 page, not a redirect page, and is its own canonical address. So a sitemap never lists a page that
// search engines are told to skip. `lastmod` is the page's own `modified` (never a made-up date); `hreflang` alternates
// come from the pages' own head (or `locales`), kept only when every address in the set is itself listed and lists the
// page back; pictures (optional) are the page's share picture and the pictures with alt text in its content.
// More than 50,000 addresses go in several files under a sitemap index, as the format requires.
import { pathKey } from './paths.mjs';
import { pageUrl } from './urls.mjs';

const MAX_URLS = 50_000;
const MAX_IMAGES = 1000;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const when = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString() : null);

/** The path of an absolute address on `base`, or null when it is another site's. */
function pathOnSite(href, base) {
  try {
    const u = new URL(href, `${base}/`);
    return u.origin === new URL(base).origin ? u.pathname : null;
  } catch {
    return null;
  }
}

/** Whether a page is listed: indexed (its own, not skipped from Markdown), and its own canonical. `page.listed` is set by pages.mjs. */
export function isListed(page, base) {
  if (!page.listed) return false;
  try {
    const c = new URL(page.canonical);
    // the same address however its characters are written ("a&b" or "a%26b"): compared decoded
    const decoded = (p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    };
    return c.origin === new URL(base).origin && !c.search && decoded(c.pathname) === decoded(new URL(pageUrl(base, page.path)).pathname);
  } catch {
    return false;
  }
}

/**
 * The alternates of each listed page: [{hreflang, href}] where every address is a listed page and the set includes the
 * page itself and lists it back (the same set on every member). `alt(page)` is the page's own list, from its head.
 */
export function alternatesOf(listed, base, alt) {
  const byKey = new Map(listed.map((p) => [pathKey(p.path), p]));
  const out = new Map();
  for (const p of listed) {
    const own = alt(p) ?? [];
    const set = own.filter((a) => {
      const k = pathOnSite(a.href, base);
      return k !== null && byKey.has(pathKey(k));
    });
    const me = pageUrl(base, p.path);
    const includesMe = set.some((a) => new URL(a.href).href === new URL(me).href);
    out.set(p, includesMe && set.filter((a) => a.hreflang !== 'x-default').length >= 2 ? set : []);
  }
  // each member must list the page back, with the same set: a page whose partner does not point back has none
  const key = (set) => set.map((a) => `${a.hreflang} ${new URL(a.href).href}`).sort().join('\n');
  for (const [p, set] of out) {
    if (!set.length) continue;
    for (const a of set) {
      const q = byKey.get(pathKey(pathOnSite(a.href, base)));
      if (q && key(out.get(q) ?? []) !== key(set)) {
        out.set(p, []);
        break;
      }
    }
  }
  return out;
}

const rank = (p) => (pathKey(p.path) === '/' ? '' : pathKey(p.path));

/**
 * The files for the listed pages: [{path, text}]. `pages`: [{path, canonical, modified, listed, images: [absolute URL]}];
 * `alt(page)` the page's own hreflang list. One file, /sitemap.xml, up to 50,000 addresses; more make /sitemap-1.xml, … and
 * /sitemap.xml as their index.
 */
export function sitemapFiles(pages, { siteUrl, images = false, alt = () => [] }) {
  const base = String(siteUrl).replace(/\/+$/, '');
  const listed = pages.filter((p) => isListed(p, base)).sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
  const alts = alternatesOf(listed, base, alt);
  const row = (p) => {
    const parts = [`<loc>${esc(new URL(p.canonical).href)}</loc>`];
    const m = when(p.modified);
    if (m) parts.push(`<lastmod>${m}</lastmod>`);
    for (const a of alts.get(p) ?? []) parts.push(`<xhtml:link rel="alternate" hreflang="${esc(a.hreflang)}" href="${esc(new URL(a.href).href)}"/>`);
    if (images) for (const src of [...new Set(p.images ?? [])].slice(0, MAX_IMAGES)) parts.push(`<image:image><image:loc>${esc(src)}</image:loc></image:image>`);
    return `<url>${parts.join('')}</url>`;
  };
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"${images ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>\n`;
  const file = (list) => `${head}${list.map(row).join('\n')}\n</urlset>\n`;
  if (listed.length <= MAX_URLS) return [{ path: '/sitemap.xml', text: file(listed), count: listed.length }];
  const files = [];
  for (let i = 0; i * MAX_URLS < listed.length; i++) files.push({ path: `/sitemap-${i + 1}.xml`, text: file(listed.slice(i * MAX_URLS, (i + 1) * MAX_URLS)), count: Math.min(MAX_URLS, listed.length - i * MAX_URLS) });
  const newest = (list) => list.map((p) => when(p.modified)).filter(Boolean).sort().pop();
  const index = files.map((f, i) => {
    const m = newest(listed.slice(i * MAX_URLS, (i + 1) * MAX_URLS));
    return `<sitemap><loc>${esc(`${base}${f.path}`)}</loc>${m ? `<lastmod>${m}</lastmod>` : ''}</sitemap>`;
  });
  return [{ path: '/sitemap.xml', text: `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${index.join('\n')}\n</sitemapindex>\n`, count: 0 }, ...files];
}
