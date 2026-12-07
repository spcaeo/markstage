// Sitemaps, written into the build from the built pages: /sitemap.xml is an index, and each copy of the site has its
// own file (/sitemap-en-us.xml, /sitemap-en-gb.xml). Every address carries the same hreflang alternates its page
// names in its head, and is the page's own canonical. Pages with noindex, pages whose canonical is another address,
// redirect pages and the 404 page are left out, so a sitemap never lists a page that search engines are told to skip.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALES, localeOf } from './i18n.mjs';
import { readSite } from './scan.mjs';
import { absolute, escapeXml } from './urls.mjs';

/** The pages a sitemap lists. */
export const listable = (page) => page.indexable && !page.redirect && page.path !== '/404/' && page.canonical === absolute(page.path);

const day = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString() : undefined);

export function sitemapFor(pages) {
  const rows = pages
    .map((p) => {
      const alts = p.hreflang.map((a) => `<xhtml:link rel="alternate" hreflang="${escapeXml(a.hreflang)}" href="${escapeXml(a.href)}"/>`).join('');
      const last = day(p.modified);
      return `<url><loc>${escapeXml(p.canonical)}</loc>${last ? `<lastmod>${last}</lastmod>` : ''}${alts}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows}\n</urlset>\n`;
}

/** The file name for a copy: 'en-GB' -> 'sitemap-en-gb.xml'. */
export const sitemapName = (copy) => `sitemap-${copy.code.toLowerCase()}.xml`;

/** Writes the index and one file per copy into `dir`. Returns { file: [addresses] } for the build log. */
export function writeSitemaps(dir, pages = readSite(dir)) {
  const written = {};
  const index = [];
  for (const copy of LOCALES) {
    const mine = pages.filter((p) => listable(p) && localeOf(p.path) === copy).sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)));
    if (!mine.length) continue;
    const name = sitemapName(copy);
    fs.writeFileSync(path.join(dir, name), sitemapFor(mine));
    const newest = mine.map((p) => day(p.modified)).filter(Boolean).sort().pop();
    index.push(`<sitemap><loc>${escapeXml(absolute(`/${name}`))}</loc>${newest ? `<lastmod>${newest}</lastmod>` : ''}</sitemap>`);
    written[name] = mine.map((p) => p.canonical);
  }
  fs.writeFileSync(path.join(dir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${index.join('\n')}\n</sitemapindex>\n`);
  return written;
}

/** An Astro integration that writes the sitemaps after the pages are built. */
export function sitemaps() {
  return {
    name: 'site-sitemaps',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const written = writeSitemaps(fileURLToPath(dir));
        for (const [name, urls] of Object.entries(written)) logger.info(`${name}: ${urls.length} addresses`);
      },
    },
  };
}
