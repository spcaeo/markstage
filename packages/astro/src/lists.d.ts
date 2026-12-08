// @markstage/astro/lists (docs/SECTIONS.md): the built-in list section's data at build time.

/** One page in a list: the data contract a site's own card markup reads. */
export interface ListItem {
  collection: string;
  id: string;
  title: string;
  /** the page's address (a site path) */
  url: string;
  /** ISO dates, or null */
  date: string | null;
  modified: string | null;
  excerpt: string;
  image: { src: string; alt: string } | null;
  /** the first author's slug, and all of them (co-authors too) */
  author: string | null;
  authors: string[];
  tags: string[];
  /** the collection's group (the name the editor's search groups the entry under) */
  section: string | null;
  pageType: string | null;
  /** the entry's own data, for anything else the card needs */
  data: Record<string, unknown>;
}

type OneOrMany = string | string[];

/** What a list shows. Every filter takes one value or a list (any of); filters together must all hold. */
export interface ListQuery {
  collection?: OneOrMany;
  pageType?: OneOrMany;
  /** a site path ("/blog/"), or "{here}" for the page the list is on */
  pathPrefix?: string;
  /** with pathPrefix: at most this many levels below it (1: the pages directly under it) */
  depth?: number;
  author?: OneOrMany;
  section?: OneOrMany;
  tag?: OneOrMany;
  /** {<data key>: value or values}: a key of the entries' data, dotted for one inside another */
  where?: Record<string, OneOrMany>;
  /** "date" (the default, newest first), "title", or a key of the entries' data */
  sort?: string;
  direction?: 'asc' | 'desc';
  /** at most this many (1 to 1000) */
  limit?: number;
  /** also list pages marked noindex */
  noindex?: boolean;
}

export function listItems(query?: ListQuery, options?: { here?: string | null; config?: unknown }): Promise<ListItem[]>;
export function listTags(items: ListItem[]): { tag: string; count: number }[];
export function tagCounts(items: { tags: string[] }[]): { tag: string; count: number }[];
export function queryOf(raw: ListQuery, options?: { collections?: string[] }): Record<string, unknown>;
