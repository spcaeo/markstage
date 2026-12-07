// The copy being rendered, and the address the visitor asked for. Under an Astro i18n rewrite, Astro.url names the
// root page the copy was rendered from; Astro.originPathname is the address as asked ('/en-gb/guides/').
import { i18n } from '../seo/i18n.mjs';

export function currentPage(astro: { originPathname?: string; url: URL }) {
  const path = astro.originPathname ?? astro.url.pathname;
  const copy = i18n.localeOf(path);
  /** the page's address as the default copy writes it: '/en-gb/guides/' -> '/guides/' (a translated page keeps its own) */
  const rootPath = copy.everyPage ? i18n.basePath(path) : path;
  return { path, copy, rootPath };
}
