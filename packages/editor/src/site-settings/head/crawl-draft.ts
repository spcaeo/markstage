// The Sitemap and robots.txt part's draft: the file's `sitemap` and `robots` as switches, the AI crawlers kept out and the
// paths robots.txt disallows (one per line), and back to only what is set (no DOM: tested alone).
import type { HeadDoc, Raw } from './doc';

export interface CrawlDraft {
  sitemap: boolean;
  images: boolean;
  robots: boolean;
  blockAi: string[];
  /** one path per line */
  disallow: string;
}

export const crawlDraftOf = (doc: HeadDoc): CrawlDraft => {
  const { sitemap, robots } = doc.head!;
  return { sitemap: sitemap.enabled, images: sitemap.images, robots: robots.enabled, blockAi: [...robots.blockAi], disallow: robots.disallow.join('\n') };
};

/** The file's `sitemap` for a draft: null when it is off (the pictures switch only shows while it is on). */
export function sitemapRaw(d: CrawlDraft): Raw | null {
  if (!d.sitemap) return null;
  return { enabled: true, ...(d.images ? { images: true } : {}) };
}

/** The file's `robots` for a draft: the lists are kept while it is off, so switching it on again gives them back. */
export function robotsRaw(d: CrawlDraft): Raw | null {
  const disallow = d.disallow.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!d.robots && !d.blockAi.length && !disallow.length) return null;
  return { enabled: d.robots, ...(d.blockAi.length ? { blockAi: d.blockAi } : {}), ...(disallow.length ? { disallow } : {}) };
}
