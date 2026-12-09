// @markstage/astro/footer: the ready-made footer parts' data (docs/FOOTER.md), for <BuiltWith /> and <ReadAs />
// (BuiltWith.astro, ReadAs.astro) and for a site that draws its own. Each part is on by default; the owner turns it
// off and edits its words in Site settings → Footer (the head settings' `footer`, @markstage/core/head-footer.mjs),
// per locale.
//
//   ---
//   import { footerOf, markdownPathOf } from '@markstage/astro/footer';
//   const { readAs } = await footerOf(Astro);
//   const md = await markdownPathOf(Astro);   // "/posts/hello.md", or null when the page has no Markdown copy
//   ---
import { localeOfPath } from '@markstage/core';
import { PROJECT_URL, footerWords, markdownPath } from '@markstage/core/head';
import { valueAt } from '@markstage/core/seo-schema';
import { skipped } from '../head/paths.mjs';
import { isNotFound } from '../head/pages.mjs';
import { decodedPath, encodePath } from '../head/urls.mjs';
import { headSettings, indexable, robotsList, siteConfig } from '../seo/index.mjs';

export { PROJECT_URL };

/** The page's locale code (its locale's, '' on a site without locales). */
export function localeCodeOf(cfg, pagePath) {
  return cfg?.locales ? (localeOfPath(cfg.locales, decodedPath(pagePath))?.code ?? '') : '';
}

/** The footer parts as the page at `pagePath` shows them: each part's switch and its words in the page's locale. */
export function footerFor(cfg, pagePath = '/') {
  return footerWords(headSettings(cfg).footer, localeCodeOf(cfg, pagePath));
}

/** The same for the page being drawn (`Astro`, or anything with `url`). */
export async function footerOf(astro) {
  return footerFor(await siteConfig(), astro?.url?.pathname ?? '/');
}

/**
 * The address of the Markdown copy the head kit writes for the page at `pagePath` ("/posts/hello/" ->
 * "/posts/hello.md", encoded for a link), or null when it writes none: the site has no `head`, the copies are off,
 * the page is a 404 page or a path the settings leave out, or its robots say noindex. `robots` is the page's robots
 * (a list or "noindex, follow"); without it, it is read from `data` (or `entry.data`) at the key hreflang reads
 * (`seo.robots` by default), as <Head> does. `status` is the page's HTTP status (404: no copy).
 */
export function markdownPathFor(cfg, pagePath = '/', { robots, data, entry, status } = {}) {
  if (!cfg?.head) return null;
  const head = headSettings(cfg);
  if (!head.markdown.pages) return null;
  const p = decodedPath(pagePath || '/');
  if (status === 404 || isNotFound(p) || skipped(p, head.markdown.skip)) return null;
  const fields = data ?? entry?.data;
  const said = robots ?? (fields ? valueAt(fields, cfg.locales?.hreflang?.robots ?? 'seo.robots') : undefined);
  if (!indexable(robotsList(said))) return null;
  return encodePath(markdownPath(p));
}

/** The same for the page being drawn (`Astro`): its path and status, and the page's robots or fields in `opts`. */
export async function markdownPathOf(astro, opts = {}) {
  return markdownPathFor(await siteConfig(), opts.path ?? astro?.url?.pathname ?? '/', { status: astro?.response?.status, ...opts });
}
