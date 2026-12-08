// @markstage/astro/lists: the built-in list section's data at build time (docs/SECTIONS.md). A page asks for the items a
// query picks, from the site's own content files, so a new post is in every list it belongs to without anyone editing
// the list. Markstage gives the data; the site's own component draws it (or the plain default, List.astro).
//
//   import { listItems } from '@markstage/astro/lists';
//   const items = await listItems({ collection: 'posts', tag: 'news', limit: 6 }, { here: Astro.url.pathname });
//
// Only live entries are listed: not drafts, not protected, not scheduled for later (the head kit's rule); the
// Markstage preview shows them all. A page marked noindex is left out unless the query says `noindex: true`.
import { isLiveEntry, listItemsFromFiles } from '@markstage/core/lists-files';
import { publicItem, queryOf, selectItems, tagCounts } from '@markstage/core/lists';
import { siteConfig } from './seo/index.mjs';

export { queryOf, tagCounts };

const basePathOf = (p) => {
  const s = String(p ?? '').split(/[?#]/)[0];
  return s.endsWith('/') ? s : `${s}/`;
};

/**
 * The items of a query ({collection, pageType, pathPrefix, includePrefix, depth, notUnder, contains, exclude, author,
 * section, tag, where, sort, dateField, direction, limit, noindex}), in order: [{collection, id, title, url, date, modified, excerpt, image, author, authors, tags, section,
 * pageType, data}]. `here`: the page the list is on (for pathPrefix "{here}"; that page is never in its own list).
 * `config`: the site config (tests); by default the project's.
 */
export async function listItems(query = {}, { here = null, config = null } = {}) {
  const cfg = config ?? (await siteConfig());
  const collections = (cfg.collections ?? []).map((c) => c.id);
  return selectItems(listItemsFromFiles(cfg), query, { here: here ? basePathOf(here) : null, live: (d) => isLiveEntry(d), collections }).map(publicItem);
}

/** A list's tags with how many of its items have each, most used first (for filter chips). */
export const listTags = (items) => tagCounts(items);
