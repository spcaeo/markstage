// The site's own words (src/content/settings/site.json) and menus, read once per build.
import { getEntry } from 'astro:content';
import type { Settings } from './schema/settings';
import { isLive } from './live';
import { resolveMenus, type AddressOf } from './menu-links';
import { authorPath, postPath } from './paths';

let cached: Settings | undefined;
export async function siteSettings(): Promise<Settings> {
  if (!cached) {
    const entry = await getEntry('settings', 'site');
    if (!entry) throw new Error('src/content/settings/site.json is missing: the site has no name or booking address');
    cached = entry.data;
  }
  return cached;
}

/** The address of a page, a topic, a post or an author: what a menu item's `entry` ("pages/about") stands for. */
const addressOf: AddressOf = async (collection, id) => {
  if (collection === 'pages' || collection === 'posts') {
    const entry = await getEntry(collection, id);
    if (!entry) return undefined;
    if (!isLive(entry)) return { problem: 'is a draft or scheduled for later, so it is not built yet' };
    if (collection === 'pages') return (entry.data as { uri: string }).uri;
    const topic = await getEntry('topics', (entry.data as { topic: string }).topic);
    if (!topic) return { problem: `names the topic "${(entry.data as { topic: string }).topic}", which does not exist` };
    return postPath(topic.data.path, (entry.data as { slug?: string }).slug ?? entry.id);
  }
  if (collection === 'topics') return (await getEntry('topics', id))?.data.path;
  if (collection === 'authors') return (await getEntry('authors', id)) ? authorPath(id) : undefined;
  return { problem: 'is in a collection with no pages: a menu can link to pages, posts, topics and authors' };
};

let menus: ReturnType<typeof read> | undefined;
async function read() {
  const entry = await getEntry('navigation', 'main');
  if (!entry) throw new Error('src/content/navigation/main.json is missing: the site has no menus');
  return resolveMenus(entry.data, addressOf);
}

/** The menus, with every `entry` link turned into its address. Stops the build when an entry is missing. */
export function siteMenus() {
  menus ??= read().catch((error) => {
    menus = undefined; // a fixed menu is read again, not remembered as an error
    throw error;
  });
  return menus;
}
