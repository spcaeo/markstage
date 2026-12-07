// The page's structured data: one JSON-LD graph with the organisation, the site, the page, its breadcrumbs and, for
// an article, the article and its author. Pure functions: Seo.astro gathers the facts and these shape them.
import { ORG_ID } from './organization.mjs';

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const iso = (d) => (d instanceof Date && !Number.isNaN(+d) ? d.toISOString() : undefined);

/** The site's node for one copy: its home address, its language. */
export function websiteNode({ homeUrl, name, lang }) {
  return { '@type': 'WebSite', '@id': `${homeUrl}#website`, url: homeUrl, name, inLanguage: lang, publisher: { '@id': ORG_ID } };
}

/** A person from an author entry. `url` is their page on this copy. */
export function personNode({ url, name, role, sameAs = [], image }) {
  return clean({
    '@type': 'Person',
    '@id': `${url}#person`,
    name,
    url,
    jobTitle: role,
    image: image ? { '@type': 'ImageObject', url: image } : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    worksFor: { '@id': ORG_ID },
  });
}

/** The trail as a BreadcrumbList; each crumb is { name, url }. */
export function breadcrumbNode(url, crumbs) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  };
}

/** The page itself: a WebPage (an article's page is one too, with the article as its main entity). */
export function pageNode({ url, homeUrl, name, description, lang, image, published, modified, hasBreadcrumb, article }) {
  return clean({
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: lang,
    isPartOf: { '@id': `${homeUrl}#website` },
    about: { '@id': ORG_ID },
    primaryImageOfPage: image ? { '@type': 'ImageObject', url: image.url, width: image.width, height: image.height } : undefined,
    datePublished: iso(published),
    dateModified: iso(modified ?? published),
    breadcrumb: hasBreadcrumb ? { '@id': `${url}#breadcrumb` } : undefined,
    mainEntity: article ? { '@id': `${url}#article` } : undefined,
  });
}

/** An article, linked to its page, its author and the organisation as publisher. */
export function articleNode({ url, headline, description, lang, image, published, modified, authorId, section }) {
  return clean({
    '@type': 'Article',
    '@id': `${url}#article`,
    headline,
    description,
    inLanguage: lang,
    mainEntityOfPage: { '@id': `${url}#webpage` },
    image: image ? { '@type': 'ImageObject', url: image.url, width: image.width, height: image.height } : undefined,
    datePublished: iso(published),
    dateModified: iso(modified ?? published),
    articleSection: section,
    author: authorId ? { '@id': authorId } : { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
  });
}

/** Nodes a layout passed in (an FAQ, a video): the same graph, so their own @context is dropped. */
export function extraNodes(items = []) {
  return items.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const { '@context': _ctx, '@graph': graph, ...rest } = item;
    return Array.isArray(graph) ? graph : [rest];
  });
}

/**
 * The text values of structured data a reader could see, by the type of the node that holds them. A name (a person's,
 * the company's) is never in this list, so it is never respelled.
 */
const READABLE = {
  Question: ['name'],
  Answer: ['text'],
  VideoObject: ['name', 'description'],
  Clip: ['name'],
  Person: ['jobTitle'],
  Organization: ['description'],
};

/**
 * The nodes with their readable text respelled for a regional copy, the same way the visible text is. A node marked
 * `_respelled: true` was respelled by whoever built it (so a part marked translate="no" kept its spelling): it is
 * left as it is and the mark is dropped.
 */
export function respellNodes(value, spell) {
  if (Array.isArray(value)) return value.map((v) => respellNodes(v, spell));
  if (!value || typeof value !== 'object') return value;
  const { _respelled, ...node } = value;
  if (_respelled) return node;
  const types = [].concat(node['@type'] ?? []);
  const own = types.flatMap((t) => READABLE[t] ?? []);
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = typeof v === 'string' && own.includes(k) ? spell(v) : respellNodes(v, spell);
  return out;
}

/** One graph. Nodes that share an @id are merged into one (the first wins, later fields fill gaps). */
export function graphOf(nodes) {
  const byId = new Map();
  const out = [];
  for (const n of nodes.filter(Boolean)) {
    const id = n['@id'];
    if (id && byId.has(id)) Object.assign(byId.get(id), { ...n, ...byId.get(id) });
    else {
      if (id) byId.set(id, n);
      out.push(n);
    }
  }
  return { '@context': 'https://schema.org', '@graph': out };
}

/** The graph as the text of a script tag: `<` is escaped so a title can never close the tag. */
export const jsonLdText = (graph) => JSON.stringify(graph).replace(/</g, '\\u003c');
