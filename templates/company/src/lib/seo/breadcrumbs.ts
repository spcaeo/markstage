// The trail to a page, worked out from its address: Home, then each parent address that is a page or a topic's hub,
// then the page itself. The visible trail (components/seo/Breadcrumbs.astro) and the structured data (Seo.astro) both
// read it here, so they always say the same.
import { getCollection } from 'astro:content';
import { isLive } from '../live';

export interface Crumb {
  name: string;
  /** an address as the default copy writes it; the caller moves it under a copy's prefix */
  path: string;
}

let known: Promise<Map<string, string>> | undefined;
async function load() {
  const [pages, topics] = await Promise.all([getCollection('pages', isLive), getCollection('topics')]);
  const names = new Map<string, string>();
  // a topic's hub first, so a hand-made page at the same address wins (as the route does)
  for (const t of topics) names.set(t.data.path, t.data.seo.breadcrumbTitle ?? t.data.title);
  for (const p of pages) names.set(p.data.uri, p.data.seo.breadcrumbTitle ?? p.data.title);
  return names;
}

/**
 * @param path the page's address (a copy with every page: without its prefix)
 * @param name the last crumb's words: the page's own breadcrumb title, else its title
 * @param homeName the first crumb's words
 * @param homePath where the first crumb goes ('/' unless the copy is a translated language with its own home)
 */
export async function trailFor(path: string, name: string, homeName: string, homePath = '/'): Promise<Crumb[]> {
  if (!import.meta.env.DEV) known ??= load();
  const names = await (import.meta.env.DEV ? load() : known!);
  const crumbs: Crumb[] = [{ name: homeName, path: homePath }];
  if (path === homePath || path === '/') return crumbs;
  const parts = path.split('/').filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const parent = `/${parts.slice(0, i).join('/')}/`;
    const found = names.get(parent);
    if (found && parent !== homePath) crumbs.push({ name: found, path: parent });
  }
  crumbs.push({ name, path });
  return crumbs;
}
