// A collection's `schema` (markstage.config, docs/SEO.md §1): which schema.org type its pages are and which field fills
// each property, so the structured data (JSON-LD) is built from the entry's fields at build time and can never differ
// from what the page says.
//
//   schema: { type: 'BlogPosting', headline: 'title', description: 'seo.description', image: 'cover.src',
//             datePublished: 'date', dateModified: 'modified', author: 'author', articleSection: 'categories[0]',
//             keywords: 'tags', inLanguage: { value: 'en-US' } }
//
// A property is a field's key (dotted, with [n] for a list item) or `{value: <constant>}`. For an article type the
// headline, description and image follow the page's own when the mapping does not name them. Pure: no Node imports.

const TYPE = /^[A-Z][A-Za-z0-9]{1,40}$/;
const PROP = /^[a-z][A-Za-z0-9]{0,40}$/;
const PATH = /^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[\d+\])*$/;
const RESERVED = new Set(['type', '@type', '@id', '@context']);

export const ARTICLE_TYPES = Object.freeze(['Article', 'BlogPosting', 'NewsArticle', 'TechArticle', 'ScholarlyArticle', 'Report']);
const DATES = new Set(['datePublished', 'dateModified', 'dateCreated', 'uploadDate', 'startDate', 'endDate', 'foundingDate']);
const IMAGES = new Set(['image', 'thumbnail', 'thumbnailUrl', 'primaryImageOfPage']);
const PEOPLE = new Set(['author', 'creator', 'contributor', 'editor']);

/** The mapping checked: `{type, props: {name: {key} | {value}}}`, or null when the collection has none. */
export function schemaConfigOf(c, fail) {
  const raw = c.schema;
  if (raw === undefined || raw === null) return null;
  const where = `collection "${c.id}" schema`;
  if (typeof raw !== 'object' || Array.isArray(raw)) fail(`${where}: must be an object such as {type: 'BlogPosting', headline: 'title'}.`);
  if (typeof raw.type !== 'string' || !TYPE.test(raw.type)) fail(`${where}: type must be a schema.org type such as "BlogPosting" or "WebPage".`);
  const props = {};
  for (const [k, v] of Object.entries(raw)) {
    if (RESERVED.has(k)) {
      if (k !== 'type') fail(`${where}: ${k} is set by Markstage.`);
      continue;
    }
    if (!PROP.test(k)) fail(`${where}: "${k}" is not a schema.org property name (it starts with a small letter, as in datePublished).`);
    if (typeof v === 'string' && PATH.test(v)) props[k] = { key: v };
    else if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && 'value' in v) props[k] = { value: v.value };
    else fail(`${where}: ${k} must be a field's key such as "seo.title" or "tags[0]", or {value: …} for a fixed value.`);
  }
  return { type: raw.type, props };
}

/** The value at `key` in `data`: dotted keys and `[n]` list items ("categories[0]", "cover.src"). */
export function valueAt(data, key) {
  let at = data;
  for (const part of String(key).split(/\.|(?=\[)/)) {
    if (at === null || at === undefined) return undefined;
    const m = /^\[(\d+)\]$/.exec(part);
    at = m ? (Array.isArray(at) ? at[Number(m[1])] : undefined) : typeof at === 'object' ? at[part] : undefined;
  }
  return at;
}

const present = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);

/** A date (a Date, an ISO string, a "2026-11-03" day) as an ISO string, or undefined when it is not a date. */
export function isoDate(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(+d) ? undefined : d.toISOString();
}

/**
 * The structured-data node for one entry.
 *   schema   the collection's checked mapping (schemaConfigOf)
 *   ctx.data the entry's fields; ctx.url the page's absolute address
 *   ctx.page what the page itself says: {title, description, image (an absolute URL), lang}, the defaults of an article
 *   ctx.absolute(src) an address or media path as an absolute URL
 *   ctx.person(value) the Person for an author field (a name or an author slug), or null for a plain name
 *   ctx.orgId the Organization's @id (the publisher of an article)
 * Returns the node, or null when the mapping gives it nothing to say.
 */
export function resolveSchema(schema, ctx) {
  if (!schema) return null;
  const { data = {}, url, page = {}, absolute = (s) => s, person = () => null, orgId } = ctx;
  const article = ARTICLE_TYPES.includes(schema.type);
  const node = { '@type': schema.type, '@id': `${url}#${article ? 'article' : schema.type.toLowerCase()}` };
  const value = (p) => ('value' in p ? p.value : valueAt(data, p.key));
  const put = (name, v) => {
    if (!present(v)) return;
    if (DATES.has(name)) {
      const iso = isoDate(v);
      if (iso) node[name] = iso;
    } else if (IMAGES.has(name)) {
      const src = Array.isArray(v) ? v[0] : v;
      const u = typeof src === 'string' ? absolute(src) : typeof src?.src === 'string' ? absolute(src.src) : null;
      if (u) node[name] = { '@type': 'ImageObject', url: u };
    } else if (PEOPLE.has(name)) {
      const list = (Array.isArray(v) ? v : [v]).filter(present).map((one) => person(one) ?? { '@type': 'Person', name: String(one) });
      if (list.length) node[name] = list.length === 1 ? list[0] : list;
    } else if (name === 'keywords') node[name] = Array.isArray(v) ? v.map(String).join(', ') : String(v);
    else if (name === 'url' && typeof v === 'string') node[name] = absolute(v);
    else node[name] = v;
  };
  for (const [name, p] of Object.entries(schema.props)) put(name, value(p));
  if (article) {
    // the headline and the rest follow the page itself, so the structured data never differs from what a reader sees
    if (!node.headline) put('headline', page.title);
    if (!node.description) put('description', page.description);
    if (!node.image && page.image) node.image = { '@type': 'ImageObject', url: page.image };
    if (!node.inLanguage && page.lang) node.inLanguage = page.lang;
    node.mainEntityOfPage = { '@type': 'WebPage', '@id': url };
    if (orgId) {
      node.publisher = { '@id': orgId };
      if (!node.author) node.author = { '@id': orgId };
    }
  }
  return node;
}
