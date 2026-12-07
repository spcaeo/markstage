// The canonical address of a page: its own, unless the page says another page is the real one.
import { absolute, sitePath, withSlash } from './urls.mjs';
import { i18n } from './i18n.mjs';

/**
 * @param requestPath the address being built, with its copy's prefix ('/en-gb/guides/')
 * @param canonical what the page says (a path or a full address), if anything
 * @returns {{ href: string, self: boolean }} the canonical link, and whether it is the page's own address
 */
export function resolveCanonical(requestPath, canonical) {
  const own = absolute(requestPath);
  if (!canonical?.trim()) return { href: own, self: true };
  const named = sitePath(canonical.trim());
  if (named === null) return { href: canonical.trim(), self: false }; // another site
  const copy = i18n.localeOf(requestPath);
  const base = copy.everyPage ? i18n.basePath(requestPath) : requestPath;
  const target = withSlash(named);
  if (target === base || target === requestPath) return { href: own, self: true };
  // another page of this site: the same copy's version of it when there is one
  return { href: absolute((copy.everyPage ? i18n.pathIn(target, copy.code) : undefined) ?? target), self: false };
}

/** Whether a robots list lets search engines index the page. */
export const isIndexable = (robots = []) => !robots.some((r) => /^(noindex|none)$/i.test(String(r).trim()));
