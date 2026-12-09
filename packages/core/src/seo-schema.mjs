// A collection's `schema` (markstage.config, docs/SEO.md §1): which schema.org type its pages are and which field fills
// each property, so the structured data (JSON-LD) is built from the entry's fields at build time and can never differ
// from what the page says.
//
//   schema: { type: 'BlogPosting', headline: 'title', description: 'seo.description', image: 'cover.src',
//             datePublished: 'date', dateModified: 'modified', author: 'author', articleSection: 'categories[0]',
//             keywords: 'tags', inLanguage: { value: 'en-US' } }
//
// `typeField: 'schemaType'` names a field whose value, when an entry sets it, is that entry's type instead of `type`
// (one page of a pages collection is an Article); the value must be a type this mapping knows (schemaTypesOf).
// A property is a field's key (dotted, with [n] for a list item) or `{value: <constant>}`. For an article type the
// headline, description and image follow the page's own when the mapping does not name them; for a Service the provider is
// the Organization. `offers`, `hasOfferCatalog`, `provider` and `areaServed` are read by seo-offers.mjs. Pure: no Node imports.

import { isoDate } from './dates.mjs';
import { htmlText } from './html-text.mjs';
import { SERVICE_TYPES, areaNode, offerCatalogNode, offersOf, providerNode } from './seo-offers.mjs';

const TYPE = /^[A-Z][A-Za-z0-9]{1,40}$/;
const PROP = /^[a-z][A-Za-z0-9]{0,40}$/;
const PATH = /^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[\d+\])*$/;
const RESERVED = new Set(['type', 'typeField', '@type', '@id', '@context']);

export const ARTICLE_TYPES = Object.freeze(['Article', 'BlogPosting', 'NewsArticle', 'TechArticle', 'ScholarlyArticle', 'Report']);
/** The kinds of page an entry may choose with `typeField`, besides the article and service types. */
export const PAGE_TYPES = Object.freeze(['WebPage', 'AboutPage', 'CollectionPage', 'ContactPage', 'ItemPage', 'ProfilePage']);

/** The types one entry may choose with `typeField`: the mapping's own, the article, service and page types. */
export const schemaTypesOf = (schema) => [...new Set([schema.type, ...ARTICLE_TYPES, ...SERVICE_TYPES, ...PAGE_TYPES])];

/**
 * The type of one entry: the value of the mapping's `typeField` in its data when that is set, else the mapping's `type`.
 * A value that is not one of schemaTypesOf stops the build, in plain words (`where` names the page).
 */
export function schemaTypeOf(schema, data = {}, where = '') {
  if (!schema.typeField) return schema.type;
  const v = valueAt(data, schema.typeField);
  if (v === undefined || v === null || v === '') return schema.type;
  const known = schemaTypesOf(schema);
  if (typeof v === 'string' && known.includes(v)) return v;
  throw new Error(`markstage: ${where ? `${where}: ` : ''}the field "${schema.typeField}" says ${JSON.stringify(String(v))}, which is not a type the schema mapping knows. Use one of ${known.join(', ')}, or leave the field empty for ${schema.type}.`);
}
const DATES = new Set(['datePublished', 'dateModified', 'dateCreated', 'uploadDate', 'startDate', 'endDate', 'foundingDate']);
const IMAGES = new Set(['image', 'thumbnail', 'thumbnailUrl', 'primaryImageOfPage']);
const PEOPLE = new Set(['author', 'creator', 'contributor', 'editor']);
// text that may come from an HTML field: tags, entities and odd spaces are made plain (html-text.mjs)
const TEXTS = new Set(['name', 'headline', 'alternativeHeadline', 'description', 'abstract', 'text', 'articleSection', 'serviceType', 'slogan']);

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
      if (k === 'typeField') continue;
      if (k !== 'type') fail(`${where}: ${k} is set by Markstage.`);
      continue;
    }
    if (!PROP.test(k)) fail(`${where}: "${k}" is not a schema.org property name (it starts with a small letter, as in datePublished).`);
    if (typeof v === 'string' && PATH.test(v)) props[k] = { key: v };
    else if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && 'value' in v) props[k] = { value: v.value };
    else fail(`${where}: ${k} must be a field's key such as "seo.title" or "tags[0]", or {value: …} for a fixed value.`);
  }
  const out = { type: raw.type, props };
  if (raw.typeField !== undefined) {
    if (typeof raw.typeField !== 'string' || !PATH.test(raw.typeField)) fail(`${where}: typeField must be a field's key such as "schemaType" (the field whose value is an entry's own schema.org type).`);
    out.typeField = raw.typeField;
  }
  return out;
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

// A date (a Date, an ISO string, a "2026-11-03" day) as an ISO string, or undefined when it is not a date. A date with no
// zone is read in MARKSTAGE_TIME_ZONE, else UTC, the same on every machine (dates.mjs).
export { isoDate };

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
  const type = schemaTypeOf(schema, data, url);
  const article = ARTICLE_TYPES.includes(type);
  // a kind of page (ContactPage, CollectionPage…) is the page's own node: the head kit's `<url>#webpage`, merged into it
  // (graphOf, the later @type wins), never a second page node beside it
  const pageKind = PAGE_TYPES.includes(type);
  const node = { '@type': type, '@id': `${url}#${article ? 'article' : pageKind ? 'webpage' : type.toLowerCase()}` };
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
    } else if (name === 'offers') {
      const offers = offersOf(v, { absolute });
      if (offers) node.offers = offers;
    } else if (name === 'hasOfferCatalog') {
      const catalog = offerCatalogNode(v, { absolute });
      if (catalog) node.hasOfferCatalog = catalog;
    } else if (name === 'provider') {
      const provider = providerNode(v);
      if (provider) node.provider = provider;
    } else if (name === 'areaServed') {
      const area = areaNode(v);
      if (area) node.areaServed = area;
    } else if (TEXTS.has(name) && typeof v === 'string') {
      const t = htmlText(v);
      if (t) node[name] = t;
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
    // a reference to the page's own WebPage node (the head kit always builds it at `<url>#webpage`), never a second WebPage
    node.mainEntityOfPage = { '@id': `${url}#webpage` };
    if (orgId) {
      node.publisher = { '@id': orgId };
      if (!node.author) node.author = { '@id': orgId };
    }
  }
  if (SERVICE_TYPES.includes(type)) {
    // a service is the site's own: its name and words follow the page, the Organization is the provider
    if (!node.name) put('name', page.title);
    if (!node.description) put('description', page.description);
    if (!node.url) node.url = url;
    if (!node.image && page.image) node.image = { '@type': 'ImageObject', url: page.image };
    if (!node.provider && orgId) node.provider = { '@id': orgId };
  }
  return node;
}
