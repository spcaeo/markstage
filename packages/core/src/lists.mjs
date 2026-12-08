// The built-in list section (docs/SECTIONS.md): the pages of a site as a list, chosen by a query and kept in step with the
// content by itself. This file is the pure part: it makes the list item of an entry, checks a query, filters, sorts and
// cuts the items, and gives the editor the real choices for its dropdowns. Reading the files is lists-files.mjs; the
// site's page asks for the items through @markstage/astro/lists.
//
// The data contract. An item is
//   { collection, id, title, url, date, modified, excerpt, image: {src, alt} | null, author, authors, tags, section,
//     pageType, data }
// `url` is the entry's page (an entry without a page is never listed); `date` / `modified` are ISO text or null; `author`
// is the first author's slug (`authors`: all of them, co-authors too); `section` is what the collection's `group` says
// (the name the editor's search groups the entry under); `pageType` is its page type's id; `data` is the entry's own
// data, for whatever the card needs besides.
// A query is
//   { collection, pageType, pathPrefix, includePrefix, depth, notUnder, contains, exclude, author, section, tag, where,
//     sort, dateField, direction, limit, noindex }
// every filter takes one value or a list of them (any of); `pathPrefix` may be "{here}" (the page the list sits on);
// `includePrefix` lists the page at the prefix too, first; `notUnder`, `contains` and `exclude` leave pages out by their
// path; `dateField` is the data key the date sort reads (by default the collection's `fields.date`);
// `where` is {<data key>: value or [values]}, each key a dotted key of the entries' data (all of them must hold).
// The site config's `lists: {kinds: ['list']}` names the section kinds of its JSON pages that are list sections, so the
// editor fills their filter fields with the real choices (withListChoices).

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const get = (o, key) => (typeof key === 'string' && key ? key.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o) : undefined);
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const iso = (v) => (v instanceof Date ? (Number.isNaN(v.getTime()) ? null : v.toISOString()) : v === null || v === undefined || v === '' ? null : String(v));
const words = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(str).filter(Boolean);
const key = (s) => str(s).toLowerCase();

export const FILTERS = Object.freeze(['collection', 'pageType', 'author', 'section', 'tag']);
export const SORTS = Object.freeze(['date', 'title']);
export const MAX_LIMIT = 1000;

/** The image of an entry as {src, alt}: the collection's `fields.image` (a path, or an object with src and alt), else its first image setting. */
function imageOf(c, data) {
  const pick = (v, alt) => {
    if (plain(v) && str(v.src)) return { src: str(v.src), alt: str(v.alt ?? get(data, alt)) };
    return typeof v === 'string' && v.trim() ? { src: v.trim(), alt: str(get(data, alt)) } : null;
  };
  if (c.fields?.image) return pick(get(data, c.fields.image), c.fields.imageAlt);
  const s = (c.settings ?? []).find((f) => f.type === 'image' && f.key);
  return s ? pick(get(data, s.key), s.alt) : null;
}

/**
 * The list item of an entry, or null when it has no page. `site`: {urlOf(c, entry), groupOf(c, entry), pageTypeOf(c.id, data),
 * authors(c, data), robotsKey}: the caller's way to ask the site config (so this file needs no config loader).
 */
export function itemOf(c, id, data, site) {
  const d = plain(data) ? data : {};
  const url = site.urlOf(c, { id, data: d });
  if (!url) return null;
  const f = c.fields ?? {};
  const authors = site.authors(c, d);
  const excerpt = str(get(d, f.excerpt)) || str(get(d, c.seo?.description));
  return {
    collection: c.id,
    id,
    title: str(get(d, f.title)) || id,
    url,
    date: iso(get(d, f.date)),
    modified: iso(get(d, f.modified)),
    excerpt,
    image: imageOf(c, d),
    author: authors[0] ?? null,
    authors,
    tags: words(get(d, f.tags)),
    section: site.groupOf(c, { id, data: d }) ?? null,
    pageType: site.pageTypeOf(c.id, d)?.id ?? null,
    data: d,
    // the search engines' own flag, kept apart from the data the card sees
    noindex: noindexed(get(d, site.robotsKey)),
  };
}

const noindexed = (v) => /(^|[\s,])(noindex|none)([\s,]|$)/i.test(Array.isArray(v) ? v.join(',') : str(v));

const SITE_PATH = /^\/[^\s]*$/;
const DATA_KEY = /^[A-Za-z_][\w-]{0,62}(?:\.[A-Za-z_][\w-]{0,62}){0,4}$/;

const asList = (v) => (v === undefined || v === null || v === '' ? [] : (Array.isArray(v) ? v : [v]).map(str).filter(Boolean));

/**
 * A query checked and made plain: filters become lists ([] = no filter), `sort` and `direction` get their defaults, `limit`
 * a whole number from 1 to 1000 (or null). `collections`: the ids the site has (a filter naming another is an error).
 * Throws an Error that says what is wrong in plain words.
 */
export function queryOf(raw, { collections = [] } = {}) {
  const q = plain(raw) ? raw : {};
  const out = {};
  for (const k of FILTERS) out[k] = asList(q[k]);
  for (const id of out.collection) if (collections.length && !collections.includes(id)) throw new Error(`list: there is no collection "${id}" (the site has ${collections.join(', ') || 'none'}).`);
  out.pathPrefix = str(q.pathPrefix);
  if (out.pathPrefix && out.pathPrefix !== '{here}' && !SITE_PATH.test(out.pathPrefix)) throw new Error(`list: pathPrefix must be a site path such as "/blog/", or "{here}" (got "${out.pathPrefix}").`);
  const depth = q.depth === undefined || q.depth === null || q.depth === '' ? null : Number(q.depth);
  if (depth !== null && !(Number.isInteger(depth) && depth >= 1)) throw new Error('list: depth must be a whole number, 1 or more (1 is the pages directly under the path).');
  out.depth = depth;
  out.includePrefix = q.includePrefix === true;
  if (out.includePrefix && !out.pathPrefix) throw new Error('list: includePrefix needs a pathPrefix (the page at that path is the one it adds).');
  out.notUnder = asList(q.notUnder);
  if (out.notUnder.some((p) => !SITE_PATH.test(p))) throw new Error(`list: notUnder must be a site path such as "/blog/old/", or a list of them (got "${out.notUnder.find((p) => !SITE_PATH.test(p))}").`);
  out.contains = asList(q.contains);
  out.exclude = asList(q.exclude);
  if (out.exclude.some((p) => !SITE_PATH.test(p))) throw new Error(`list: exclude must be site paths such as "/about/" (got "${out.exclude.find((p) => !SITE_PATH.test(p))}").`);
  out.sort = str(q.sort) || 'date';
  if (!/^[A-Za-z_][\w.-]*$/.test(out.sort)) throw new Error(`list: sort must be "date", "title" or a key of the entries' data (got "${out.sort}").`);
  out.dateField = str(q.dateField) || null;
  if (out.dateField && !DATA_KEY.test(out.dateField)) throw new Error(`list: dateField must be a key of the entries' data, such as "pubDate" (got "${out.dateField}").`);
  if (out.dateField && out.sort !== 'date') throw new Error(`list: dateField is for the date sort; with sort "${out.sort}" it does nothing, so leave it out.`);
  const dir = str(q.direction).toLowerCase();
  if (dir && dir !== 'asc' && dir !== 'desc') throw new Error('list: direction must be "asc" or "desc".');
  out.direction = dir || (out.sort === 'date' ? 'desc' : 'asc');
  const limit = q.limit === undefined || q.limit === null || q.limit === '' ? null : Number(q.limit);
  if (limit !== null && !(Number.isInteger(limit) && limit >= 1)) throw new Error('list: limit must be a whole number, 1 or more.');
  out.limit = limit === null ? null : Math.min(limit, MAX_LIMIT);
  out.noindex = q.noindex === true;
  out.where = [];
  if (q.where !== undefined && q.where !== null && q.where !== '') {
    if (!plain(q.where)) throw new Error('list: where must be {<data key>: value}, for example {"topic": "guides"}.');
    for (const [k, v] of Object.entries(q.where)) {
      if (!DATA_KEY.test(k)) throw new Error(`list: "${k}" in where is not a data key (letters, digits, _ and -, dotted for a key inside another).`);
      const values = asList(v);
      if (values.length) out.where.push([k, values]);
    }
  }
  return out;
}

const KIND = /^[A-Za-z][\w-]{0,62}$/;

/** The config's `lists`: {kinds: [section kind, ...]} (the JSON page sections that are list sections), or null. */
export function listsConfigOf(raw, fail) {
  if (raw === undefined || raw === null || raw === false) return null;
  if (!plain(raw)) fail('lists must be {kinds: ["list"]}: the section kinds of the JSON pages that are list sections.');
  const kinds = raw.kinds ?? [];
  if (!Array.isArray(kinds) || kinds.length > 20 || kinds.some((k) => typeof k !== 'string' || !KIND.test(k))) fail('lists.kinds must be a list of section kinds, such as ["list"].');
  return { kinds: [...new Set(kinds)] };
}

const withSlash = (p) => (p.endsWith('/') ? p : `${p}/`);
/** A site path made comparable: no query or hash, one slash at the end. */
const pathKey = (p) => withSlash(String(p).split(/[?#]/)[0]);

/** True when `url` is under `prefix` (never the prefix page itself); `depth`: at most that many path levels below it. */
export function underPath(url, prefix, depth = null) {
  const base = withSlash(prefix);
  const u = withSlash(url.split(/[?#]/)[0]);
  if (!u.startsWith(base) || u === base) return false;
  const rest = u.slice(base.length).split('/').filter(Boolean);
  return depth === null || rest.length <= depth;
}

const dateKey = (v) => {
  const t = Date.parse(v ?? '');
  return Number.isFinite(t) ? t : null;
};
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function sortValue(item, by, dateField) {
  if (by === 'date') return dateKey(dateField ? iso(get(item.data, dateField)) : item.date);
  if (by === 'title') return item.title;
  const v = get(item.data, by);
  return typeof v === 'number' || typeof v === 'string' ? v : v instanceof Date ? v.getTime() : null;
}

/**
 * The items a query picks, in order. Filters all apply (and); each lists its values (or). `here`: the page the list is on
 * (`{here}` in a path; that page is never in its own list). `live`: the build's rule for a live entry (an item that is
 * not live is never listed). A page marked noindex is left out unless the query says `noindex: true`.
 */
export function selectItems(items, rawQuery, { here = null, live = () => true, collections = [] } = {}) {
  const q = queryOf(rawQuery, { collections });
  const prefix = q.pathPrefix === '{here}' ? here : q.pathPrefix;
  if (q.pathPrefix === '{here}' && !here) throw new Error('list: pathPrefix "{here}" needs the page the list is on (pass { here }).');
  // includePrefix: the page at the prefix is listed (first), even when it is the page the list is on
  const hub = prefix && q.includePrefix ? pathKey(prefix) : null;
  const self = here && pathKey(here) !== hub ? pathKey(here) : null;
  const leftOut = new Set(q.exclude.map(pathKey));
  const notUnder = q.notUnder.map(pathKey);
  const any = (want, have) => !want.length || want.some((w) => have.some((h) => key(h) === key(w)));
  const picked = items.filter(
    (i) =>
      live(i.data, i) &&
      (q.noindex || !i.noindex) &&
      (!self || pathKey(i.url) !== self) &&
      !leftOut.has(pathKey(i.url)) &&
      !notUnder.some((p) => pathKey(i.url).startsWith(p)) &&
      (!q.contains.length || q.contains.some((c) => i.url.split(/[?#]/)[0].includes(c))) &&
      any(q.collection, [i.collection]) &&
      any(q.pageType, i.pageType ? [i.pageType] : []) &&
      any(q.author, i.authors) &&
      any(q.section, i.section ? [i.section] : []) &&
      any(q.tag, i.tags) &&
      q.where.every(([k, want]) => {
        const v = get(i.data, k);
        return any(want, (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map(str));
      }) &&
      (!prefix || (hub && pathKey(i.url) === hub) || underPath(i.url, prefix, q.depth)),
  );
  const sign = q.direction === 'desc' ? -1 : 1;
  picked.sort((a, b) => {
    if (hub && (pathKey(a.url) === hub) !== (pathKey(b.url) === hub)) return pathKey(a.url) === hub ? -1 : 1;
    const [x, y] = [sortValue(a, q.sort, q.dateField), sortValue(b, q.sort, q.dateField)];
    // an entry without the value goes last, whichever way the list runs
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    const c = x === null ? 0 : typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
    return sign * c || collator.compare(a.title, b.title) || collator.compare(a.id, b.id);
  });
  return q.limit ? picked.slice(0, q.limit) : picked;
}

/** The items as the site's page sees them: no private flags. */
export const publicItem = ({ noindex: _n, ...item }) => item;

/** The tags of some items with how many items have each, most used first. */
export function tagCounts(items) {
  const n = new Map();
  for (const i of items) for (const t of new Set(i.tags)) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || collator.compare(a.tag, b.tag));
}

/**
 * The real choices for the editor's dropdowns: the collections with a page, the page types, the authors, the sections and
 * the tags the content really has. `authorNames`: slug -> name (from the author files). Sorted by name.
 */
export function choicesOf(items, { collections = [], pageTypes = [], authorNames = new Map() } = {}) {
  const uniq = (list) => [...new Set(list)].sort((a, b) => collator.compare(a, b));
  const withPage = new Set(items.map((i) => i.collection));
  return {
    collection: collections.filter((c) => withPage.has(c.id)).map((c) => ({ value: c.id, label: c.label ?? c.id })),
    pageType: pageTypes.map((t) => ({ value: t.id, label: t.label ?? t.id })),
    author: uniq(items.flatMap((i) => i.authors)).map((slug) => ({ value: slug, label: authorNames.get(slug) ?? slug })),
    section: uniq(items.map((i) => i.section).filter(Boolean)).map((s) => ({ value: s, label: s })),
    tag: uniq(items.flatMap((i) => i.tags)).map((t) => ({ value: t, label: t })),
  };
}

/**
 * The schema descriptor (docs/API-SCHEMA.md) with the filter fields of the site's list sections made dropdowns of the
 * real choices ("Any" first). `kinds`: the section kinds that are lists (config `lists.kinds`). The descriptor is not
 * changed: a copy is returned. A filter field the kind does not have is left alone.
 */
export function withListChoices(descriptor, kinds, choices) {
  if (!descriptor || !kinds?.length) return descriptor;
  const copy = structuredClone(descriptor);
  const visit = (f) => {
    if (!plain(f)) return;
    if (f.type === 'conditional') {
      for (const kind of kinds) {
        const branch = f.values?.[kind];
        if (branch?.type !== 'object') continue;
        for (const k of FILTERS) {
          const old = branch.fields?.[k];
          if (!old) continue;
          branch.fields[k] = { ...old, type: 'select', options: [{ label: 'Any', value: '' }, ...choices[k]], default: '' };
        }
      }
    }
    for (const sub of [...Object.values(f.fields ?? {}), ...Object.values(f.values ?? {}), f.item, f.discriminant]) visit(sub);
  };
  visit(copy);
  return copy;
}
