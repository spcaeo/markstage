// The structured data (JSON-LD) of a page, as one graph: the Organization from the head settings, the site, the page, its
// breadcrumbs, the article or other type its collection's `schema` maps from the fields, and what its sections say (an
// FAQ, a video). Plain functions that return plain objects: no Astro, no disk. The addresses come in absolute.
// docs/SEO.md §1: "schema is generated from the fields, never stored by hand".

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const base = (siteUrl) => String(siteUrl ?? '').replace(/\/+$/, '');

/** The @id every page gives the site's organization, so search engines see one company. */
export const orgId = (siteUrl) => `${base(siteUrl)}/#organization`;

/** The Organization from the head settings (`organization`), the site's name when the settings give none. */
export function organizationNode({ siteUrl, siteName, org = {}, absolute = (s) => s }) {
  const name = org.name || siteName;
  if (!name) return null;
  return clean({
    '@type': 'Organization',
    '@id': orgId(siteUrl),
    name,
    legalName: org.legalName && org.legalName !== name ? org.legalName : undefined,
    url: `${base(siteUrl)}/`,
    logo: org.logo ? { '@type': 'ImageObject', url: absolute(org.logo) } : undefined,
    description: org.description,
    email: org.email,
    telephone: org.phone,
    foundingDate: org.foundingYear ? String(org.foundingYear) : undefined,
    address: org.address || org.country ? clean({ '@type': 'PostalAddress', streetAddress: org.address, addressCountry: org.country }) : undefined,
    contactPoint: org.email || org.phone ? [clean({ '@type': 'ContactPoint', contactType: 'customer support', email: org.email, telephone: org.phone })] : undefined,
    sameAs: org.sameAs,
  });
}

/** The site: one per home page address (each language copy has its own). */
export function websiteNode({ homeUrl, name, lang, siteUrl }) {
  return clean({ '@type': 'WebSite', '@id': `${homeUrl}#website`, url: homeUrl, name, inLanguage: lang, publisher: { '@id': orgId(siteUrl) } });
}

/** The page itself. `image` is {url, width?, height?}. */
export function webPageNode({ url, homeUrl, name, description, lang, image, published, modified, breadcrumb, siteUrl }) {
  return clean({
    '@type': 'WebPage',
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
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  };
}

/** An FAQ: `items` are [{question, answer}] (answers may hold HTML; the tags are dropped). */
export function faqNode(items = [], { url } = {}) {
  const text = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const mainEntity = items
    .map((i) => ({ q: text(i?.question), a: text(i?.answer) }))
    .filter((i) => i.q && i.a)
    .map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } }));
  if (!mainEntity.length) return null;
  return clean({ '@type': 'FAQPage', '@id': url ? `${url}#faq` : undefined, mainEntity });
}

/** A video on the page. `uploadDate` is required by Google; a video without one, a name or a thumbnail is left out. */
export function videoNode({ name, description, thumbnail, uploadDate, embedUrl, contentUrl, duration, url } = {}, { absolute = (s) => s } = {}) {
  if (!name || !thumbnail || !uploadDate || !(embedUrl || contentUrl)) return null;
  const date = new Date(uploadDate);
  if (Number.isNaN(+date)) return null;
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
 * section's `value`. Without rules the usual names are tried for an `faq` section and a `video` section.
 */
export const SECTION_RULES = Object.freeze({
  faq: { as: 'faq', items: 'items', question: 'question', answer: 'answer' },
  video: { as: 'video', name: 'title', description: 'description', thumbnail: 'poster', uploadDate: 'uploadDate', embedUrl: 'embedUrl', contentUrl: 'contentUrl', duration: 'duration' },
});

const at = (o, key) => (key ? key.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o) : undefined);

export function sectionNodes(sections, { url, rules = SECTION_RULES, absolute } = {}) {
  const out = [];
  let n = 0;
  for (const s of Array.isArray(sections) ? sections : []) {
    const rule = rules[String(s?.discriminant ?? s?.kind ?? '')];
    if (!rule || !s?.value) continue;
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
