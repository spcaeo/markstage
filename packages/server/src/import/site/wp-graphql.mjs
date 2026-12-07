// WordPress's GraphQL API (the WPGraphQL plugin) read for the site import (docs/IMPORT.md "WordPress through GraphQL").
// Headless sites (a Next.js or Faust front end) often block the REST API but keep GraphQL. Every public content type
// (`contentNodes`: posts, pages and custom types), the media the entries use, the authors, and the featured image,
// categories, tags and parent of each entry are read; an SEO plugin's fields with `seo: 'rankmath' | 'yoast'`, and
// anything else (ACF fields, say) with `fields`, a GraphQL selection added to every entry. The answers are made into
// the REST shapes and go through the same bundle as the REST read (convert/wordpress.mjs fromRest), so everything after
// is the same. Only GET requests are sent (a query in the address, never a mutation), one at a time, through the same
// reader as every source (sources.mjs: the SSRF guard, the read's limits, a credential sent to the site only and kept
// nowhere). With an application password the entries come with every status and the block markup itself.
import { HttpError } from '../../util.mjs';
import { fromRest, isMachinery } from '../convert/wordpress.mjs';
import { READ_LIMITS, reader, siteAddress } from './sources.mjs';
import { mediaIdsOf } from './wp-api.mjs';

const STATI = 'PUBLISH, FUTURE, DRAFT, PENDING, PRIVATE';
/** The SEO plugins' fields, as their GraphQL extensions name them. A site whose plugin names them otherwise says so in `fields`. */
export const SEO_SELECTIONS = Object.freeze({
  rankmath: '... on NodeWithRankMathSeo { seo { title description robots focusKeywords canonicalUrl openGraph { image { url } } } }',
  yoast: '... on Post { seo { title metaDesc canonical metaRobotsNoindex metaRobotsNofollow focuskw opengraphImage { sourceUrl } } } ... on Page { seo { title metaDesc canonical metaRobotsNoindex metaRobotsNofollow focuskw opengraphImage { sourceUrl } } }',
});
const EXTRA_OK = /^[\w\s{}().:,"'!\[\]@$=-]*$/;
const KNOWN = new Set(['__typename', 'databaseId', 'contentTypeName', 'status', 'slug', 'uri', 'link', 'date', 'dateGmt', 'modified', 'modifiedGmt', 'title', 'content', 'rawContent', 'excerpt', 'author', 'featuredImage', 'parentDatabaseId', 'categories', 'tags', 'seo']);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const compact = (q) => q.replace(/\s+/g, ' ').trim();

/** `fields` (a GraphQL selection for every entry) checked: plain selection syntax, balanced braces, nothing else. */
export function checkSelection(fields) {
  if (fields === undefined || fields === null || fields === '') return '';
  const text = String(fields).trim();
  let depth = 0;
  for (const ch of text) {
    if (ch === '{') depth++;
    if (ch === '}' && --depth < 0) break;
  }
  if (typeof fields !== 'string' || text.length > 4000 || !EXTRA_OK.test(text) || depth !== 0 || /\b(mutation|subscription|fragment|query)\b/.test(text)) {
    throw new HttpError(422, 'invalid', 'fields is a GraphQL selection for each entry, such as "... on Page { pageFields { contentLayout } }" (balanced braces, no query or mutation).', { field: 'fields' });
  }
  return text;
}

/** The query for the entries (`seo`, `extra`: selections added to each). */
export const contentQuery = (seo, extra) =>
  compact(`query($after: String) { contentNodes(first: ${READ_LIMITS.perPage}, after: $after, where: { stati: [${STATI}] }) { pageInfo { hasNextPage endCursor } nodes {
    __typename databaseId contentTypeName status slug uri link date dateGmt modified modifiedGmt
    ... on NodeWithTitle { title }
    ... on NodeWithContentEditor { content rawContent: content(format: RAW) }
    ... on NodeWithExcerpt { excerpt(format: RAW) }
    ... on NodeWithAuthor { author { node { databaseId slug name } } }
    ... on NodeWithFeaturedImage { featuredImage { node { databaseId } } }
    ... on HierarchicalContentNode { parentDatabaseId }
    ... on Post { categories { nodes { name } } tags { nodes { name } } }
    ${SEO_SELECTIONS[seo] ?? ''}
    ${extra}
  } } }`);

const MEDIA_FIELDS = 'databaseId sourceUrl altText title caption link parentDatabaseId';
const mediaQuery = (ids) => compact(`query($after: String) { mediaItems(first: ${READ_LIMITS.perPage}, after: $after${ids ? `, where: { in: [${ids.map((i) => `"${i}"`).join(', ')}] }` : ''}) { pageInfo { hasNextPage endCursor } nodes { ${MEDIA_FIELDS} } } }`);
const usersQuery = compact(`query($after: String) { users(first: ${READ_LIMITS.perPage}, after: $after) { pageInfo { hasNextPage endCursor } nodes { databaseId slug name description url } } }`);

/** The SEO fields of an entry as the bundle reads a head: {title, description, robots, image, canonical, focusKeywords}. */
export function seoHeadOf(s) {
  if (!isObj(s)) return null;
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const robots = Array.isArray(s.robots) ? s.robots.filter((x) => typeof x === 'string').join(', ') : str(s.robots) ?? (s.metaRobotsNoindex || s.metaRobotsNofollow ? [s.metaRobotsNoindex ?? 'index', s.metaRobotsNofollow ?? 'follow'].join(', ') : null);
  const focus = Array.isArray(s.focusKeywords ?? s.focuskw) ? (s.focusKeywords ?? s.focuskw).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : str(s.focusKeywords ?? s.focuskw)?.split(',').map((x) => x.trim()).filter(Boolean) ?? [];
  const out = {
    title: str(s.title),
    description: str(s.description ?? s.metaDesc),
    robots: robots || null,
    image: str(s.openGraph?.image?.url ?? s.opengraphImage?.sourceUrl ?? s.opengraphImage?.mediaItemUrl),
    canonical: str(s.canonicalUrl ?? s.canonical),
    ...(focus.length ? { focusKeywords: focus } : {}),
  };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}

/**
 * WPGraphQL: {url, endpoint?, user?, password?, seo?, fields?, media?}. `endpoint` is the GraphQL address when it is not
 * <url>/graphql; `seo` 'rankmath' | 'yoast' adds that plugin's fields; `fields` is a selection added to each entry
 * (ACF fields, a plugin's data), whose results are offered in the mapping as `acf.<name>`. A bundle (convert/bundle.mjs).
 */
export async function readWordpressGraphql(app, { url, endpoint, user, password, seo, fields, media = 'used' }) {
  const base = siteAddress(url);
  const at = endpoint ? siteAddress(endpoint, 'the GraphQL address') : `${base}/graphql`;
  if (seo !== undefined && seo !== null && seo !== '' && !Object.hasOwn(SEO_SELECTIONS, seo)) throw new HttpError(422, 'invalid', `seo is ${Object.keys(SEO_SELECTIONS).map((k) => `“${k}”`).join(' or ')}.`, { field: 'seo' });
  const extra = checkSelection(fields);
  const signed = Boolean(user && password);
  if (Boolean(user) !== Boolean(password)) throw new HttpError(422, 'invalid', 'Give both the user name and the application password, or neither.', { field: 'password' });
  const headers = signed ? { Authorization: `Basic ${Buffer.from(`${user}:${String(password).replace(/\s+/g, '')}`).toString('base64')}` } : {};
  const get = reader(app, [password, String(password ?? '').replace(/\s+/g, ''), headers.Authorization]);
  const notes = [];

  /** One query (a GET: the query and its variables in the address); the `data`, or a plain error. */
  async function ask(query, variables = {}) {
    const r = (await get(`${at}?query=${encodeURIComponent(query)}&variables=${encodeURIComponent(JSON.stringify(variables))}`, { headers })).json;
    const problem = Array.isArray(r?.errors) && r.errors.length ? String(r.errors[0]?.message ?? 'an error').slice(0, 300) : null;
    if (!isObj(r?.data)) throw new HttpError(422, 'source-failed', `WordPress's GraphQL answered with an error${problem ? `: ${problem}` : ''}. Check the address${extra || seo ? ' and the fields given' : ''}.`);
    return { data: r.data, problem };
  }
  /** Every page of a connection: the nodes of `data[name]`, following the cursor. */
  const connection = async (name, query) => {
    const out = [];
    let after = null;
    // the cursor, not the page size, says whether there is more (a site may give fewer than it was asked for)
    for (let n = 1; n <= READ_LIMITS.pages; n++) {
      const { data, problem } = await ask(query, { after });
      if (problem && !notes.some((x) => x.text.includes(problem))) notes.push({ kind: 'source', text: `WordPress's GraphQL reported a problem (${problem.replace(/\.$/, '')}); what it could still give was read.` });
      const c = data[name];
      out.push(...(Array.isArray(c?.nodes) ? c.nodes.filter(isObj) : []));
      after = c?.pageInfo?.hasNextPage ? c.pageInfo.endCursor : null;
      if (!after) break;
    }
    return out;
  };

  // ---- the site, and its kinds of content (read softly: some sites keep both private)
  let site = { name: '', url: base };
  try {
    const s = (await ask('{ generalSettings { title url } }')).data.generalSettings;
    if (isObj(s)) site = { name: s.title ?? '', url: s.url ?? base };
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
  }
  let typeNames = [];
  try {
    typeNames = (await ask(`{ contentTypes(first: ${READ_LIMITS.perPage}) { nodes { name label hierarchical } } }`)).data.contentTypes?.nodes ?? [];
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
  }

  // ---- the entries
  const nodes = (await connection('contentNodes', contentQuery(seo, extra))).filter((n) => n.contentTypeName && n.contentTypeName !== 'attachment' && !isMachinery(n.contentTypeName) && n.databaseId);
  if (signed && !nodes.some((n) => n.rawContent)) notes.push({ kind: 'source', text: 'WordPress’s GraphQL gave no block markup (the raw content), so the entries were read as the theme shows them.' });

  // ---- the media the entries use (by id), or every one
  const entryMedia = (n) => mediaIdsOf({ featured_media: n.featuredImage?.node?.databaseId, content: { raw: n.rawContent ?? n.content ?? '' } });
  let files;
  if (media === 'all') files = await connection('mediaItems', mediaQuery(null));
  else {
    const ids = [...new Set(nodes.flatMap((n) => [...entryMedia(n)]))].sort((a, b) => a - b);
    files = [];
    for (let i = 0; i < ids.length; i += READ_LIMITS.perPage) files.push(...(await connection('mediaItems', mediaQuery(ids.slice(i, i + READ_LIMITS.perPage)))));
  }
  let users = [];
  try {
    users = await connection('users', usersQuery);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    notes.push({ kind: 'source', text: `WordPress did not list its users (${e.message.replace(/\.$/, '')}); each entry's author comes from its own data.` });
  }

  // ---- into the REST shapes, and the same bundle
  const ids = { cat: new Map(), tag: new Map() };
  const idOf = (map, name) => (map.has(name) ? map.get(name) : (map.set(name, map.size + 1), map.size));
  const authors = new Map(users.map((u) => [u.databaseId, { id: u.databaseId, slug: u.slug, name: u.name, description: u.description, url: u.url }]));
  for (const n of nodes) {
    const a = n.author?.node;
    if (a?.databaseId && !authors.has(a.databaseId)) authors.set(a.databaseId, { id: a.databaseId, slug: a.slug, name: a.name });
  }
  const extras = (n) => Object.fromEntries(Object.entries(n).filter(([k, v]) => !KNOWN.has(k) && v !== undefined));
  const entries = nodes.map((n) => {
    const e = extras(n);
    return {
      id: n.databaseId,
      type: n.contentTypeName,
      status: n.status,
      title: { raw: n.title ?? '' },
      slug: n.slug ?? '',
      link: n.link ?? '',
      date_gmt: n.dateGmt ? `${String(n.dateGmt).replace(/Z$/, '')}` : undefined,
      date: n.date,
      modified_gmt: n.modifiedGmt ? `${String(n.modifiedGmt).replace(/Z$/, '')}` : undefined,
      modified: n.modified,
      author: n.author?.node?.databaseId ?? 0,
      categories: (n.categories?.nodes ?? []).map((c) => idOf(ids.cat, c.name)),
      tags: (n.tags?.nodes ?? []).map((t) => idOf(ids.tag, t.name)),
      excerpt: { raw: n.excerpt ?? '' },
      content: { raw: n.rawContent || n.content || '' },
      featured_media: n.featuredImage?.node?.databaseId ?? 0,
      parent: n.parentDatabaseId ?? 0,
      acf: Object.keys(e).length ? e : null,
      rankMathHead: seoHeadOf(n.seo),
    };
  });
  const types = typeNames.filter((t) => isObj(t) && typeof t.name === 'string' && t.name !== 'attachment' && !isMachinery(t.name)).map((t) => ({ slug: t.name, name: t.label ?? t.name, hierarchical: Boolean(t.hierarchical) }));
  const bundle = fromRest({
    site: { url: site.url, home: site.url, name: site.name },
    entries,
    types,
    media: files.map((m) => ({ id: m.databaseId, source_url: m.sourceUrl, alt_text: m.altText ?? '', title: { rendered: m.title ?? '' }, caption: { rendered: m.caption ?? '' }, link: m.link ?? '', post: m.parentDatabaseId ?? 0 })),
    users: [...authors.values()].map((u) => ({ id: u.id, slug: u.slug, name: u.name, description: u.description ?? '', url: u.url ?? '' })),
    categories: [...ids.cat].map(([name, id]) => ({ id, name })),
    tags: [...ids.tag].map(([name, id]) => ({ id, name })),
  });
  return { ...bundle, notes };
}
