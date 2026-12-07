// The company template: a business site with landing pages, a blog in topics and Markstage set up.
// `npm run dev` serves it on 127.0.0.1:18241 with the editor at /markstage/; `npm run build` builds the site alone.
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import markstage from '@markstage/astro';
import { SITE, LOCALES, DEFAULT_LOCALE, astroLocale } from './src/site/site.mjs';
import { seo } from './src/lib/seo/index.mjs';
import { astroRedirects } from './src/lib/seo/redirects.mjs';

const others = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

export default defineConfig({
  site: SITE,
  trailingSlash: 'always',
  // Astro's content store and picture cache stay in this folder, not in node_modules/.astro, which every copy of the
  // site that shares the same packages would also share: a stale entry from one copy then shows up in another.
  cacheDir: './.astro-cache',
  build: { format: 'directory' },
  // old addresses (src/site/redirects.json); the build also writes them to dist/_redirects
  redirects: astroRedirects(),
  // Every copy with `everyPage` is the root's pages again under its prefix: Astro renders each root route there
  // with Astro.currentLocale set, and the page respells and re-links itself (src/components/locale/Finish.astro).
  i18n: {
    defaultLocale: astroLocale(DEFAULT_LOCALE.code),
    locales: LOCALES.map((l) => astroLocale(l.code)),
    fallback: Object.fromEntries(others.filter((l) => l.everyPage).map((l) => [astroLocale(l.code), astroLocale(DEFAULT_LOCALE.code)])),
    routing: { prefixDefaultLocale: false, fallbackType: 'rewrite' },
  },
  // scripts are always files, never inlined into a page, so the security policy (public/_headers) can say 'self' for
  // them and needs a hash only for the small inline scripts the layout writes
  vite: { build: { assetsInlineLimit: 0 } },
  // seo(): the redirect file, the sitemaps and the build checks (src/lib/seo/). It comes after markstage(), whose head
  // kit writes the Markdown copies first, so a link to one is found.
  integrations: [mdx(), markstage(), seo()],
});
