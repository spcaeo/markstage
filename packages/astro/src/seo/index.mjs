// @markstage/astro/seo: what a page puts in its <head> for search engines and share cards, from the entry's own fields
// (docs/HEAD-KIT.md "The head component"). <Head> (Head.astro) draws it; `headFor` is the same without Astro.
//
//   ---
//   import Head from '@markstage/astro/seo';
//   const post = await getEntry('posts', Astro.params.slug);
//   ---
//   <head><Head collection="posts" entry={post} trail={[{ name: 'Home', path: '/' }, { name: 'Blog', path: '/blog/' }, { name: post.data.title, path: Astro.url.pathname }]} /></head>
//
// It reads the collection's `seo` and `social` settings (which keys hold the search title and description and the
// share card), its `schema` (the structured data, built from the fields), the head settings file (`social`, `organization`)
// and `locales` (hreflang, og:locale). Every value can be given as a prop to override the field.
import path from 'node:path';
import { alternates as localeAlternates, emitsHreflang, localeOfPath, localePath } from '@markstage/core';
import { personJsonLd } from '@markstage/core/authors';
import { readHead } from '@markstage/core/head';
import { ARTICLE_TYPES, PAGE_TYPES, isoDate, resolveSchema, schemaTypeOf, valueAt } from '@markstage/core/seo-schema';
import fs from 'node:fs';
import { CONFIG_KEY } from '../authors.mjs';
import { readAuthor } from '../authors-files.mjs';
import { loadConfig, urlOf } from '../config.mjs';
import { decodedPath, pageUrl } from '../head/urls.mjs';
import { imageInfoFor } from './image-info.mjs';
import { orgId, sectionNodes } from './jsonld.mjs';
import { mdxFaqNode } from './mdx-faq.mjs';
import { headModel } from './model.mjs';
import { trailFor } from './trail.mjs';

export { headHtml, headModel } from './model.mjs';
export { mdxFaqNode } from './mdx-faq.mjs';
export { breadcrumbNode, extraNodes, faqNode, graphOf, jsonLdText, orgId, organizationNode, sectionNodes, videoNode, webPageNode, websiteNode } from './jsonld.mjs';
export { aggregateOfferNode, areaNode, audienceNode, channelNode, offerCatalogNode, offerNode, offersOf, providerNode, serviceNode } from '@markstage/core/seo-offers';
export { indexable, robotsList } from './model.mjs';

const str = (v) => (v === undefined || v === null ? '' : typeof v === 'string' ? v : String(v));
const first = (...vs) => vs.find((v) => v !== undefined && v !== null && v !== '');

const cache = new Map();
/** The head settings (`social`, `organization`) from the settings file, re-read when the file changes. */
export function headSettings(cfg) {
  if (!cfg?.head) return readHead(null).head;
  let stat = null;
  try {
    stat = fs.statSync(cfg.head.absFile);
  } catch {
    // no file yet: the defaults
  }
  const key = stat ? `${cfg.head.absFile}:${stat.mtimeMs}:${stat.size}` : cfg.head.absFile;
  if (cache.get(cfg.head.absFile)?.key === key) return cache.get(cfg.head.absFile).head;
  let raw = null;
  if (stat) {
    try {
      raw = JSON.parse(fs.readFileSync(cfg.head.absFile, 'utf8'));
    } catch (e) {
      throw new Error(`markstage: ${cfg.head.file} is not valid JSON: ${e.message}`);
    }
  }
  const { head, issues } = readHead(raw, { collections: cfg.collections.map((c) => c.id), locales: cfg.locales?.list?.map((l) => l.code) ?? [] });
  if (issues.length) throw new Error(`markstage: ${cfg.head.file} has ${issues.length === 1 ? 'a problem' : `${issues.length} problems`}:\n${issues.map((i) => `  ${i.path || '(file)'}: ${i.message}`).join('\n')}`);
  cache.set(cfg.head.absFile, { key, head });
  return head;
}

/** The model of one page's head. `cfg` is the normalized site config; `props` are <Head>'s props. */
export function headFor(cfg, props = {}) {
  const settings = headSettings(cfg);
  const c = props.collection ? cfg.collections.find((x) => x.id === props.collection) : null;
  if (props.collection && !c) throw new Error(`markstage: <Head collection="${props.collection}">: the site has no such collection.`);
  const entry = props.entry ?? null;
  const data = entry?.data ?? props.data ?? {};
  const siteUrl = cfg.siteUrl ?? '';
  if (!siteUrl) throw new Error('markstage: <Head> needs the site’s address (`site` in astro.config or siteUrl in markstage.config) for the links it writes.');
  const pagePath = decodedPath(props.path ?? (entry && c ? urlOf(c, { id: entry.id, data }) : null) ?? '/') || '/';
  // a media path is served from the site's root only when the media folder is under public/; a site that builds its
  // pictures (src/assets) gives <Head> the picture's built address in `image` instead, and a path it cannot place is left out
  const dir = cfg.media.dir.replace(/^\/+|\/+$/g, '');
  const mediaBase = /^public(\/|$)/.test(dir) ? `/${dir.replace(/^public\/?/, '')}/`.replace(/\/+$/, '/') : null;
  /** an address as an absolute URL: a full address as it is, a site path on the site, a media path under the media folder ('' when it cannot be placed) */
  const absolute = (src) => {
    const s = str(src);
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith('/')) return pageUrl(siteUrl, s);
    return s && mediaBase ? pageUrl(siteUrl, `${mediaBase}${s.replace(/^\.?\/+/, '')}`) : '';
  };
  const at = (key) => (key ? valueAt(data, key) : undefined);
  const hre = cfg.locales?.hreflang ?? {};

  // the page's own facts: a prop, else the collection's field
  const title = str(first(props.title, at(c?.seo?.title), at(c?.fields?.title), props.fallbackTitle));
  const description = str(first(props.description, at(c?.seo?.description), at(c?.fields?.excerpt)));
  const card = {
    title: str(first(props.card?.title, at(c?.social?.title))),
    description: str(first(props.card?.description, at(c?.social?.description))),
    image: str(first(props.card?.image, at(c?.social?.image))),
  };
  const cover = c?.settings?.find((f) => f.type === 'image');
  const image = first(props.image, cover ? at(cover.key) : undefined);
  const imageAlt = first(props.imageAlt, cover?.alt ? at(cover.alt) : undefined, cover?.altFallback ? at(cover.altFallback) : undefined);
  const robots = first(props.robots, at(hre.robots ?? 'seo.robots'));
  const canonical = str(first(props.canonical, at(hre.canonical ?? 'seo.canonical')));
  // dates: a prop, else the collection's `fields.published` / `fields.modified`, else the `schema` mapping's datePublished /
  // dateModified, else `fields.date` (the publish date) (docs/HEAD-KIT.md "Dates")
  const mapped = (name) => {
    const p = c?.schema?.props?.[name];
    return p ? ('value' in p ? p.value : at(p.key)) : undefined;
  };
  const published = first(props.published, at(c?.fields?.published), mapped('datePublished'), at(c?.fields?.date));
  const modified = first(props.modified, at(c?.fields?.modified), mapped('dateModified'));
  const tags = first(props.tags, at(c?.fields?.tags));
  const type = props.type ?? (c?.schema && ARTICLE_TYPES.includes(schemaTypeOf(c.schema, data, pagePath)) ? 'article' : 'website');

  // languages: the copy this path is in, and the other copies of this page
  const locales = cfg.locales;
  const here = locales ? localeOfPath(locales, pagePath) : null;
  const basePath = here?.prefix && pagePath.startsWith(here.prefix) ? pagePath.slice(here.prefix.length) || '/' : pagePath;
  const lang = here?.code ?? '';
  const hreflang = locales && emitsHreflang(locales, data, basePath, siteUrl).ok ? localeAlternates(locales, basePath) : [];
  const alternateLangs = locales ? locales.list.filter((l) => l.code !== here?.code).map((l) => l.code) : [];
  const homePath = here ? localePath(here, '/') : '/';

  // authors: an author file gives the Person (linked from the article); a plain name makes one in the schema
  const people = [];
  const authorKey = c?.fields?.author;
  const authorSlug = typeof (props.author ?? at(authorKey)) === 'string' ? str(props.author ?? at(authorKey)) : '';
  const authorFile = cfg.authors && authorSlug ? readAuthor(cfg.authors, authorSlug) : null;
  const personFor = (value) => {
    const f = cfg.authors && typeof value === 'string' ? readAuthor(cfg.authors, value) : null;
    if (!f) return null;
    const node = personJsonLd(f.profile, { acfg: cfg.authors, siteUrl, organization: orgId(siteUrl), context: false });
    if (!people.some((p) => p['@id'] === node['@id'])) people.push(node);
    return node['@id'] ? { '@id': node['@id'] } : null;
  };

  const url = pageUrl(siteUrl, pagePath);
  // the picture the card shows (the model takes the first of these that can be placed on the site): its size and type are read from its file
  const shownSrc = [card.image, image, settings.social.image].find((src) => src && absolute(src));
  const imageInfo = shownSrc ? imageInfoFor(cfg, shownSrc) : null;
  const page = { title, description, robots, canonical, type, image, imageAlt, imageInfo, card, published, modified, tags: Array.isArray(tags) ? tags.map(str) : [], section: str(props.section ?? at(c?.schema?.props?.articleSection?.key)), author: authorFile?.profile?.url ? { url: authorFile.profile.url } : null };
  // the structured data of the collection's `schema`, built from the fields (and the page's own words for an article)
  const shownImage = shownSrc ? absolute(shownSrc) : '';
  const node = c?.schema
    ? resolveSchema(c.schema, { data, url: canonical ? absolute(canonical) : url, page: { title, description, image: shownImage, lang }, absolute, person: personFor, orgId: orgId(siteUrl) })
    : null;
  if (authorFile && !node) personFor(authorSlug);
  const sections = props.sections ?? (c?.format === 'json' ? data.sections : undefined);
  const schemaUrl = canonical ? absolute(canonical) : url;
  const offKey = props.structuredDataKey ?? cfg.head?.structuredDataKey;
  // an MDX entry's FAQ components, when the collection names them (`faq`): one FAQPage from the items in its MDX
  const faq = mdxFaqNode(c, entry, { url: schemaUrl, offKey });
  // <Head webPageType>: the kind of page the #webpage node is; it wins over a collection schema's page type
  const webPageType = props.webPageType;
  if (webPageType !== undefined && !PAGE_TYPES.includes(webPageType)) throw new Error(`markstage: <Head> webPageType ${JSON.stringify(String(webPageType))} is not a kind of page. Use one of ${PAGE_TYPES.join(', ')}.`);
  if (webPageType && node && PAGE_TYPES.includes(node['@type'])) node['@type'] = webPageType;
  const nodes = [...people, ...(node ? [node] : []), ...sectionNodes(sections, { url: schemaUrl, rules: props.sectionRules, absolute, offKey }), ...(faq ? [faq] : [])];
  // the breadcrumbs, first one found: the `trail` prop, the page's own field, the collection's rule (trail.mjs)
  const trail = props.trail ?? trailFor(cfg, c?.breadcrumbs, { data, name: str(first(at(c?.fields?.title), title)), path: pagePath, basePath, locale: here }) ?? [];
  return headModel({
    siteUrl,
    siteName: cfg.siteName,
    social: settings.social,
    org: settings.organization,
    absolute,
    path: pagePath,
    homePath,
    lang,
    alternateLangs,
    page,
    trail,
    alternates: hreflang,
    nodes,
    jsonLd: props.jsonLd ?? [],
    titleTemplate: props.titleTemplate,
    webPageType,
  });
}

let loaded = null;
/** The site's normalized config: the integration's, else the project the process runs in (a script, a test). */
export async function siteConfig() {
  const given = globalThis[CONFIG_KEY];
  if (given) return given;
  loaded ??= loadConfig(path.resolve(process.cwd())).then((r) => r?.config ?? null);
  const cfg = await loaded;
  if (!cfg) throw new Error('markstage: <Head> found no markstage.config in the project.');
  return cfg;
}

/** The page's language code for `<html lang>` ("en-US"): its locale's, else the head settings' page language. */
export async function langOf(pagePath) {
  const cfg = await siteConfig();
  const here = cfg.locales ? localeOfPath(cfg.locales, decodedPath(pagePath)) : null;
  return here?.code ?? headSettings(cfg).social.locale ?? '';
}
