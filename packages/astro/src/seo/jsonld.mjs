// The structured data (JSON-LD) of a page, as one graph: the Organization from the head settings, the site, the page, its
// breadcrumbs, the article or other type its collection's `schema` maps from the fields, and what its sections say (an
// FAQ, a video). Plain functions that return plain objects: no Astro, no disk. The addresses come in absolute.
// docs/SEO.md §1: "schema is generated from the fields, never stored by hand".

import { parseDate } from '@markstage/core/dates';
import { htmlText } from '@markstage/core/html-text';
import { orgId } from './org-node.mjs';

export { orgId, organizationNode } from './org-node.mjs';

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const base = (siteUrl) => String(siteUrl ?? '').replace(/\/+$/, '');

/** The site: one per home page address (each language copy has its own). */
export function websiteNode({ homeUrl, name, lang, siteUrl }) {
  return clean({ '@type': 'WebSite', '@id': `${homeUrl}#website`, url: homeUrl, name, inLanguage: lang, publisher: { '@id': orgId(siteUrl) } });
}

/** The page itself. `image` is {url, width?, height?}; `type` a kind of page (PAGE_TYPES), WebPage by default. */
export function webPageNode({ url, homeUrl, name, description, lang, image, published, modified, breadcrumb, siteUrl, type }) {
  return clean({
    '@type': type ?? 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: lang,
    isPartOf: { '@id': `${homeUrl}#website` },
    about: { '@id': orgId(siteUrl) },
    primaryImageOfPage: image ? clean({ '@type': 'ImageObject', url: image.url, width: image.width, height: image.height }) : undefined,
    datePublished: published,
    dateModified: modified ?? published,
    breadcrumb: breadcrumb ? { '@id': `${url}#breadcrumb` } : undefined,
  });
}

/** The trail as a BreadcrumbList; each crumb is {name, url}. */
export function breadcrumbNode(url, crumbs) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: htmlText(c.name), item: c.url })),
  };
}

/** An FAQ: `items` are [{question, answer}] (they may hold HTML: tags become spaces, entities become text, see htmlText). */
export function faqNode(items = [], { url } = {}) {
  const mainEntity = items
    .map((i) => ({ q: htmlText(i?.question), a: htmlText(i?.answer) }))
    .filter((i) => i.q && i.a)
    .map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } }));
  if (!mainEntity.length) return null;
  return clean({ '@type': 'FAQPage', '@id': url ? `${url}#faq` : undefined, mainEntity });
}

/** A video on the page. `uploadDate` is required by Google; a video without one, a name or a thumbnail is left out. */
export function videoNode({ name: rawName, description: rawDescription, thumbnail, uploadDate, embedUrl, contentUrl, duration, url } = {}, { absolute = (s) => s } = {}) {
  const name = htmlText(rawName);
  const description = htmlText(rawDescription);
  if (!name || !thumbnail || !uploadDate || !(embedUrl || contentUrl)) return null;
  const date = parseDate(uploadDate);
  if (!date) return null;
  return clean({
    '@type': 'VideoObject',
    '@id': url ? `${url}#video` : undefined,
    name,
    description,
    thumbnailUrl: [absolute(thumbnail)],
    uploadDate: date.toISOString(),
    embedUrl,
    contentUrl,
    duration,
  });
}

/**
 * The nodes a page's sections say, by the shape each kind of section has. `rules` maps a section's kind (its
 * `discriminant`) to what it is: `{faq: {as: 'faq', items: 'items', question: 'question', answer: 'answer'}, video:
 * {as: 'video', name: 'title', thumbnail: 'poster', uploadDate: 'date', embedUrl: 'url'}}`: each value a key in the
 * section's `value`. Without rules the usual names are tried for an `faq` section and a `video` section. A section whose
 * value says `structuredData: false` (the key `offKey` names) makes no node.
 */
export const SECTION_RULES = Object.freeze({
  faq: { as: 'faq', items: 'items', question: 'question', answer: 'answer' },
  video: { as: 'video', name: 'title', description: 'description', thumbnail: 'poster', uploadDate: 'uploadDate', embedUrl: 'embedUrl', contentUrl: 'contentUrl', duration: 'duration' },
});

const at = (o, key) => (key ? key.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o) : undefined);

/** The key a section's value uses to switch its structured data off (`structuredData: false`); a site may name another with `head.structuredDataKey`. */
export const SECTION_OFF_KEY = 'structuredData';

export function sectionNodes(sections, { url, rules = SECTION_RULES, absolute, offKey = SECTION_OFF_KEY } = {}) {
  const out = [];
  let n = 0;
  for (const s of Array.isArray(sections) ? sections : []) {
    const rule = rules[String(s?.discriminant ?? s?.kind ?? '')];
    if (!rule || !s?.value) continue;
    // a section can opt out: `structuredData: false` in its value (or on the section itself) makes no node for it
    if (offKey && (s.value?.[offKey] === false || s[offKey] === false)) continue;
    const v = s.value;
    if (rule.as === 'faq') {
      const list = at(v, rule.items);
      const node = faqNode((Array.isArray(list) ? list : []).map((i) => ({ question: at(i, rule.question), answer: at(i, rule.answer) })), { url: n++ ? `${url}-${n}` : url });
      if (node) out.push(node);
    } else if (rule.as === 'video') {
      const node = videoNode(Object.fromEntries(['name', 'description', 'thumbnail', 'uploadDate', 'embedUrl', 'contentUrl', 'duration'].map((k) => [k, at(v, rule[k])])), { absolute });
      if (node) out.push(node);
    }
  }
  return out;
}

/** Nodes a page passed in itself: the same graph, so their own @context is dropped. */
export function extraNodes(items = []) {
  return items.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const { '@context': _ctx, '@graph': graph, ...rest } = item;
    return Array.isArray(graph) ? graph : [rest];
  });
}

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isScalar = (v) => v === null || typeof v !== 'object';

/**
 * Two values of one property of one node (`later` is the node that came later, a site's own `jsonLd` last):
 *   - a property only one of them has is kept;
 *   - two objects are merged property by property, by this same rule, so a richer object on either side loses nothing;
 *   - two lists of plain values (sameAs, a list of types) are joined without repeats;
 *   - two other lists (contact points, offers, offices): the later list is used whole, because a list written on
 *     purpose is the complete list, and mixing it with a generated one would repeat or contradict entries;
 *   - anything else: the later value.
 */
function mergeValue(earlier, later) {
  if (later === undefined) return earlier;
  if (earlier === undefined) return later;
  if (isPlain(earlier) && isPlain(later)) return mergeNode(earlier, later);
  if (Array.isArray(earlier) && Array.isArray(later)) {
    if (earlier.every(isScalar) && later.every(isScalar)) return [...new Set([...earlier, ...later])];
    return later.length ? later : earlier;
  }
  return later;
}

function mergeNode(earlier, later) {
  const out = { ...earlier };
  for (const [k, v] of Object.entries(later)) out[k] = mergeValue(earlier[k], v);
  return out;
}

/**
 * One graph. Nodes that share an @id are merged into one, at the place of the first (docs/HEAD-KIT.md "Structured data
 * from the fields"): the Organization Markstage writes from the head settings comes first, so a node a site gives for
 * the same @id (`jsonLd`) adds to it and, where both say something, wins; see mergeValue for how each kind of value
 * is merged.
 */
export function graphOf(nodes) {
  const at = new Map();
  const out = [];
  for (const n of nodes.filter(Boolean)) {
    const id = n['@id'];
    if (id && at.has(id)) out[at.get(id)] = mergeNode(out[at.get(id)], n);
    else {
      if (id) at.set(id, out.length);
      out.push(n);
    }
  }
  return { '@context': 'https://schema.org', '@graph': out };
}

/** The graph as the text of a script tag: `<` is escaped so a title can never close the tag. */
export const jsonLdText = (graph) => JSON.stringify(graph).replace(/</g, '\\u003c');
