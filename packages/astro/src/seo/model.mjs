// What a page puts in its <head> for search engines and share cards, as plain data: the title, description, robots,
// canonical, hreflang and icon links, the Open Graph and Twitter tags and one JSON-LD graph. Pure: it takes the page's
// facts and the head settings and gives back a list of tags, so the same model is drawn by <Head> (Head.astro), checked
// by the tests and used by a site that draws its own head. Rules (docs/HEAD-KIT.md "The head component"):
//   - a page's own social card (title, description, picture) comes before the site's defaults (the head settings)
//   - a page that is not indexed, or whose canonical is another page, emits no hreflang
//   - every URL is absolute (the icon links too, unless the head settings say iconUrls "relative"); a page path stays decoded in the data and is encoded in the URL (urls.mjs)
//   - no tracking here: the head kit adds it (docs/HEAD-KIT.md "Tracking"), never in a preview
import { htmlText } from '@markstage/core/html-text';
import { isoDate } from '@markstage/core/seo-schema';
import { breadcrumbNode, extraNodes, graphOf, jsonLdText, organizationNode, webPageNode, websiteNode } from './jsonld.mjs';

const meta = (key, content, by = 'name') => (content === undefined || content === null || content === '' ? null : { tag: 'meta', attrs: { [by]: key, content: String(content) } });
const link = (rel, href, extra = {}) => (href ? { tag: 'link', attrs: { rel, ...extra, href } } : null);

/** A robots value (a list, or "noindex, follow") as a list of directives. */
export const robotsList = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((d) => String(d).trim()).filter(Boolean);
/** True when the directives let search engines index the page. */
export const indexable = (robots) => !robots.some((r) => /^(noindex|none)$/i.test(r));

const DEFAULT_ROBOTS = Object.freeze(['index', 'follow', 'max-image-preview:large']);
const ogLocale = (code) => String(code ?? '').replace('-', '_');

/**
 * @param {object} i
 *   siteUrl, siteName   the site's address and name (markstage.config)
 *   social, org         the head settings' `social` and `organization` (core readHead)
 *   absolute(src)       an address, a site path or a media path as an absolute URL
 *   path                this page's path, decoded ("/café/"); url is made from it
 *   lang                the page's language code ("en-US"), and `alternateLangs` the other copies' codes (og:locale:alternate)
 *   page                {title, description, robots, canonical, type: 'website'|'article', image, imageAlt, imageInfo: {width,
 *                       height, type} of the picture when known, card: {title,
 *                       description, image}, published, modified, tags: [], section, author: {url, name}}
 *   trail               [{name, path}] the breadcrumbs, the page itself last
 *   alternates          [{hreflang, path}] the other copies of this page (core alternates()); emitted for an indexed page
 *                       that is its own canonical
 *   nodes               the structured data nodes of this page (its collection's `schema`, its sections, its author)
 *   titleTemplate       how the title is written: "%s | {site}" (the default), "%s" for the title alone
 *   webPageType         the kind of page the #webpage node is (ContactPage, AboutPage…), WebPage by default
 * @returns {{title: string, tags: {tag: string, attrs: object}[], graph: object}}
 */
export function headModel(i) {
  const { siteUrl, siteName, social, org, absolute, path, page, lang, alternateLangs = [], trail = [], alternates = [], nodes = [] } = i;
  const own = absolute(path);
  const site = String(siteUrl ?? '').replace(/\/+$/, '');
  const robots = robotsList(page.robots).length ? robotsList(page.robots) : [...DEFAULT_ROBOTS];
  const canonical = page.canonical ? absolute(page.canonical) : own;
  const self = canonical === own;
  const isIndexable = indexable(robots);
  const name = social.siteName || siteName || '';

  // the title: with the site's name after it unless it is there already, or this is the home page
  const text = String(page.title ?? '').trim();
  const template = i.titleTemplate ?? '%s | {site}';
  const title = !name || path === '/' || text.toLowerCase().includes(name.toLowerCase()) || !template.includes('%s') ? text : template.replace('%s', text).replace('{site}', name);
  const description = String(page.description ?? '').trim();

  // the card: the page's own words and picture, then the page's, then the site's defaults
  const card = page.card ?? {};
  const cardTitle = String(card.title ?? '').trim() || text;
  const cardDescription = String(card.description ?? '').trim() || description;
  // the first of the card's, the page's and the site's pictures that can be placed on the site
  const shown = [card.image, page.image, social.image].find((src) => src && absolute(src));
  const image = shown ? absolute(shown) : '';
  // the alt of the picture shown: the default share picture keeps its own description; a page's picture has the page's
  const imageAlt = (shown && shown === social.image && shown !== card.image && shown !== page.image ? social.imageAlt || page.imageAlt : page.imageAlt) || text;
  const article = page.type === 'article';
  const twitterCard = image ? social.twitterCard || 'summary_large_image' : 'summary';
  const published = isoDate(page.published);
  const modified = isoDate(page.modified);

  // the icon links: a full address, or (iconUrls "relative") a site path, so a preview or staging host serves its own icons; every other URL stays absolute
  const iconHref = (src) => {
    const a = src ? absolute(src) : '';
    if (!a || social.iconUrls !== 'relative') return a;
    try {
      const u = new URL(a);
      return site && u.origin === new URL(site).origin ? `${u.pathname}${u.search}` : a;
    } catch {
      return a;
    }
  };

  const tags = [
    meta('description', description),
    meta('robots', robots.join(', ')),
    link('canonical', canonical),
    ...(isIndexable && self ? alternates.map((a) => link('alternate', absolute(a.path), { hreflang: a.hreflang })) : []),
    link('icon', iconHref(social.icons?.favicon)),
    link('apple-touch-icon', iconHref(social.icons?.appleTouchIcon)),
    meta('og:site_name', name, 'property'),
    meta('og:locale', ogLocale(social.locale || lang), 'property'),
    ...alternateLangs.map((l) => meta('og:locale:alternate', ogLocale(l), 'property')),
    meta('og:type', article ? 'article' : 'website', 'property'),
    meta('og:title', cardTitle, 'property'),
    meta('og:description', cardDescription, 'property'),
    meta('og:url', canonical, 'property'),
    meta('og:image', image, 'property'),
    image && /^https:/.test(image) && page.imageInfo ? meta('og:image:secure_url', image, 'property') : null,
    image && page.imageInfo?.type ? meta('og:image:type', page.imageInfo.type, 'property') : null,
    image && page.imageInfo?.width ? meta('og:image:width', page.imageInfo.width, 'property') : null,
    image && page.imageInfo?.height ? meta('og:image:height', page.imageInfo.height, 'property') : null,
    image ? meta('og:image:alt', imageAlt, 'property') : null,
    article ? meta('article:published_time', published, 'property') : null,
    article ? meta('article:modified_time', modified ?? published, 'property') : null,
    article && page.author?.url ? meta('article:author', absolute(page.author.url), 'property') : null,
    article ? meta('article:section', page.section, 'property') : null,
    ...(article ? (page.tags ?? []).map((t) => meta('article:tag', t, 'property')) : []),
    meta('twitter:card', twitterCard),
    meta('twitter:site', social.twitterSite),
    meta('twitter:title', cardTitle),
    meta('twitter:description', cardDescription),
    meta('twitter:image', image),
    image ? meta('twitter:image:alt', imageAlt) : null,
  ].filter(Boolean);

  // the structured data: the organization, the site, this page, its breadcrumbs, then what the page's fields and sections say
  const homeUrl = absolute(i.homePath ?? '/');
  const crumbs = trail.map((c) => ({ name: c.name, url: absolute(c.path) }));
  const graph = graphOf([
    organizationNode({ siteUrl: site, siteName: name, org, absolute }),
    websiteNode({ homeUrl, name, lang, siteUrl: site }),
    webPageNode({ url: canonical, homeUrl, name: htmlText(text), description: htmlText(description), lang, image: image ? { url: image, width: page.imageInfo?.width, height: page.imageInfo?.height } : null, published: article ? published : undefined, modified: article ? modified : undefined, breadcrumb: crumbs.length > 1, siteUrl: site, type: i.webPageType }),
    crumbs.length > 1 ? breadcrumbNode(canonical, crumbs) : null,
    ...nodes,
    ...extraNodes(i.jsonLd ?? []),
  ]);
  return { title, tags, graph, robots, indexable: isIndexable, canonical };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The model as HTML text (for a test, or a site that writes its head as a string). */
export function headHtml(model) {
  const tags = model.tags.map((t) => `<${t.tag} ${Object.entries(t.attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>`);
  return [`<title>${esc(model.title)}</title>`, ...tags, `<script type="application/ld+json">${jsonLdText(model.graph)}</script>`].join('\n');
}
