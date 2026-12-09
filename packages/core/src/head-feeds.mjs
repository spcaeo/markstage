// The RSS feeds a site gets (docs/HEAD-KIT.md "Feeds"). The settings file's `feeds` says which:
//   missing, or []   automatic: one feed at /rss.xml of every dated collection, newest first, at most 50, titled with
//                    the site's name (none when the site has no dated collection)
//   false            no feeds at all
//   a list           exactly those feeds
// A collection is dated when its config names its date field (`fields.date`) or has a date setting, and it has a page
// address (`url`): its entries are things that come out over time (posts, news, case studies), not pages.
// Pure: the build, the server's settings API and the import all read the feeds through feedsOf(), so they agree.

export const AUTO_FEED = Object.freeze({ id: 'rss', path: '/rss.xml', limit: 50 });

/** What the settings' `feeds` asks for: 'auto' (missing or []), 'off' (false) or 'own' (a list of feeds). */
export function feedModeOf(raw) {
  if (raw === false) return 'off';
  return Array.isArray(raw) && raw.length ? 'own' : 'auto';
}

/** The automatic feed of the dated collections ([{id, dated}]), or [] when there are none. */
export function autoFeeds(collections = [], { siteName = '' } = {}) {
  const ids = collections.filter((c) => c?.dated).map((c) => c.id);
  if (!ids.length) return [];
  return [{ id: AUTO_FEED.id, title: String(siteName ?? '').trim() || 'Feed', description: '', path: AUTO_FEED.path, collections: ids, limit: AUTO_FEED.limit }];
}

/** The feeds the site gets: the settings' own list, none when off, or the automatic one. */
export function feedsOf(head, { collections = [], siteName = '' } = {}) {
  if (head?.feedMode === 'off') return [];
  if (head?.feedMode === 'own') return head.feeds;
  return autoFeeds(collections, { siteName });
}

/**
 * Whether a collection's raw config (as markstage.config writes it) is dated: it names `fields.date` or has a date
 * setting at its date key, and it has a page address.
 */
export function isDated(c) {
  if (!c || (typeof c.url !== 'string' && typeof c.url !== 'function')) return false;
  // `fields: {date: null}` says the collection has no date
  if (c.fields && Object.hasOwn(c.fields, 'date') && !c.fields.date) return false;
  const named = typeof c.fields?.date === 'string' && c.fields.date !== '';
  const key = named ? c.fields.date : 'date';
  return named || (Array.isArray(c.settings) && c.settings.some((s) => s?.type === 'date' && s.key === key));
}
