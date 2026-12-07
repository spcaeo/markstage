// Every address of the site is built here, so its shape changes in one place. All paths end with "/".
import { SITE, LOCALES, DEFAULT_LOCALE, astroLocale } from '../site/site.mjs';

export type LocaleCode = string;

/** The copy a site path belongs to, from its prefix: '/en-gb/blog/' -> the en-GB entry; anything else, the default. */
export function localeOfPath(path = '/') {
  return (
    LOCALES.filter((l) => l.prefix)
      .sort((a, b) => b.prefix.length - a.prefix.length)
      .find((l) => path === `${l.prefix}/` || path.startsWith(`${l.prefix}/`)) ?? DEFAULT_LOCALE
  );
}

/** The copy Astro is rendering (Astro.currentLocale is the code in lower case). */
export function localeOfAstro(current?: string) {
  return LOCALES.find((l) => astroLocale(l.code) === current) ?? DEFAULT_LOCALE;
}

/** The path without its prefix: '/en-gb/blog/' -> '/blog/'. */
export function basePath(path = '/') {
  const l = localeOfPath(path);
  return l.prefix ? path.slice(l.prefix.length) || '/' : path;
}

/** A root path inside a copy: localize('/blog/', 'en-GB') -> '/en-gb/blog/'. */
export function localize(path: string, code: LocaleCode = DEFAULT_LOCALE.code) {
  const l = LOCALES.find((x) => x.code === code) ?? DEFAULT_LOCALE;
  return `${l.prefix}${path.startsWith('/') ? path : `/${path}`}`;
}

/** A post's address: its topic's path, then its slug. */
export const postPath = (topicPath: string, slug: string) => `${topicPath.endsWith('/') ? topicPath : `${topicPath}/`}${slug}/`;
export const authorPath = (id: string) => `/author/${id}/`;
export const blogPath = (page = 1) => (page <= 1 ? '/blog/' : `/blog/page/${page}/`);

/** The full address on the live site. */
export const absoluteUrl = (path: string) => new URL(path, SITE).href;

/** The catch-all route's parameter for a path: '/' -> undefined, '/a/b/' -> 'a/b'. */
export const slugParam = (path: string) => path.replace(/^\/|\/$/g, '') || undefined;
