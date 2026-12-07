// Which copies of a page exist and where. One source for <html lang>, canonical and hreflang in the head, the
// sitemaps' xhtml:link alternates and the build checks. Plain JavaScript so the build integrations can read it.
//
// A copy with `everyPage` (a regional copy such as /en-gb/) is the root's pages again under its prefix. A copy without
// it (a translated language) has only the pages someone translated; src/site/translations.json joins them:
//   { "groups": [ { "en-US": "/about/", "fr": "/fr/a-propos/" } ] }
// The key is a copy's code, the value that page's address in it. Each group is one page in several languages.
import { LOCALES, DEFAULT_LOCALE } from '../../site/site.mjs';
import translationFile from '../../site/translations.json' with { type: 'json' };

/**
 * The address helpers for a set of copies. `makeI18n(LOCALES, DEFAULT_LOCALE, groups)` is the site's own; a test
 * can make one with other copies.
 */
export function makeI18n(locales, defaultLocale, groups = []) {
  const prefixed = locales.filter((l) => l.prefix).sort((a, b) => b.prefix.length - a.prefix.length);
  const byPath = new Map();
  for (const g of groups) for (const p of Object.values(g)) byPath.set(p, g);

  /** The copy a site path belongs to, from its prefix: '/en-gb/blog/' -> the en-GB entry; any other path, the default. */
  const localeOf = (path = '/') => prefixed.find((l) => path === `${l.prefix}/` || path.startsWith(`${l.prefix}/`)) ?? defaultLocale;

  /** The path without its copy's prefix ('/en-gb/blog/' -> '/blog/'). */
  const basePath = (path = '/') => {
    const l = localeOf(path);
    return l.prefix ? path.slice(l.prefix.length) || '/' : path;
  };

  /**
   * The links a page at `path` carries: one per copy that has it (itself included), then x-default (the default
   * copy's page). Every member of the set gets the same list, so the links point back at each other. A page that is
   * the only one of its language and in no group has none.
   */
  function alternates(path) {
    const own = localeOf(path);
    const base = basePath(path);
    const group = byPath.get(path) ?? (own.everyPage ? byPath.get(base) : undefined);
    // the address the regional copies derive from: this page's own (a regional copy), or the group's original
    const member = group && locales.find((l) => l.everyPage && group[l.code]);
    const root = own.everyPage ? base : member ? basePath(group[member.code]) : undefined;
    const out = [];
    for (const l of locales) {
      const p = l.everyPage ? (root === undefined ? undefined : `${l.prefix}${root}`) : (group?.[l.code] ?? (l === own ? path : undefined));
      if (p) out.push({ hreflang: l.code, path: p });
    }
    if (!own.everyPage && out.length < 2) return [];
    const x = out.find((a) => a.hreflang === defaultLocale.code);
    return x ? [...out, { hreflang: 'x-default', path: x.path }] : out;
  }

  /** The same page in another copy ('/blog/', 'en-GB' -> '/en-gb/blog/'), or undefined when that copy lacks it. */
  const pathIn = (path, code) => alternates(path).find((a) => a.hreflang === code)?.path;

  /** True for an address that belongs to a translated language's own folder ('/fr/a-propos/'), not to the root's routes. */
  const inTranslatedCopy = (path) => {
    const l = localeOf(path);
    return l !== defaultLocale && !l.everyPage;
  };

  return { LOCALES: locales, DEFAULT_LOCALE: defaultLocale, localeOf, basePath, alternates, pathIn, inTranslatedCopy };
}

export const i18n = makeI18n(LOCALES, DEFAULT_LOCALE, translationFile.groups);
export const { localeOf, basePath, alternates, pathIn, inTranslatedCopy } = i18n;
export { LOCALES, DEFAULT_LOCALE };
