// The feeds' draft of Search & AI: the file's `feeds` (core's head-feeds.mjs: missing or [] automatic, false off, a
// list the site's own) as a switch and a list, and back (no DOM: tested alone).
import type { FeedRow, HeadDoc } from './doc';

/** The feeds as the screen edits them: the switch, and the list (the automatic feed while nothing is set). */
export interface FeedsDraft {
  on: boolean;
  feeds: FeedRow[];
}

export function feedsDraftOf(doc: Pick<HeadDoc, 'head' | 'feedMode' | 'autoFeeds'>): FeedsDraft {
  const mode = doc.feedMode ?? 'own';
  return structuredClone({ on: mode !== 'off', feeds: mode === 'auto' ? (doc.autoFeeds ?? []) : (doc.head?.feeds ?? []) });
}

const rowRaw = (f: FeedRow) => ({ id: f.id, title: f.title.trim(), ...(f.description.trim() ? { description: f.description.trim() } : {}), path: f.path.trim(), collections: f.collections, limit: f.limit });

/**
 * What the file's `feeds` becomes: false when the switch is off (or the last feed was removed), left out (undefined)
 * when the list is the automatic one, so it keeps following the site's dated collections, else the list.
 */
export function feedsRaw(draft: FeedsDraft, auto: FeedRow[] = []): Record<string, unknown>[] | false | undefined {
  if (!draft.on) return false;
  const rows = draft.feeds.map(rowRaw);
  if (JSON.stringify(rows) === JSON.stringify(auto.map(rowRaw))) return undefined;
  return rows.length ? rows : false;
}

/** The list is the automatic feed, as nothing set makes it. */
export const isAutoFeeds = (draft: FeedsDraft, auto: FeedRow[] = []) => draft.on && auto.length > 0 && feedsRaw(draft, auto) === undefined;
