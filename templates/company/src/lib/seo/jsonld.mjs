// The parts of the page's structured data that are this site's own: the article (with its author and the organisation as
// publisher), the person, and the respelling of the words a reader could see. The organisation, the site, the page, the
// breadcrumbs and the graph itself are built by Markstage (`@markstage/astro/seo/data`, used by Seo.astro).
import { orgId } from '@markstage/astro/seo/data';
import { SITE } from '../../site/site.mjs';

const ORG_ID = orgId(SITE);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const iso = (d) => (d instanceof Date && !Number.isNaN(+d) ? d.toISOString() : undefined);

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
