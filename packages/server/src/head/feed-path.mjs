// The address of the site's RSS feed, read from the head settings as the build reads them (core's feedsOf): the
// automatic /rss.xml of the dated collections, the first of the site's own feeds, or null when it makes none. The
// WordPress import sends the old site's /feed/ there.
import fs from 'node:fs';

export async function siteFeedPath(config) {
  if (!config?.head?.absFile) return null;
  const { feedsOf, readHead } = await import('@markstage/core/head');
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(config.head.absFile, 'utf8'));
  } catch {
    raw = null;
  }
  const { head } = readHead(raw, { collections: (config.collections ?? []).map((c) => c.id) });
  const feeds = feedsOf(head, { collections: config.collections ?? [], siteName: config.siteName ?? '' });
  return (feeds.find((f) => f.path === '/rss.xml') ?? feeds[0])?.path ?? null;
}
