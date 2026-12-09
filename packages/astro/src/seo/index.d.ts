// Types for @markstage/astro/seo/data (the head component's model, without Astro).
export interface HeadTag {
  tag: 'meta' | 'link';
  attrs: Record<string, string>;
}

export interface HeadModel {
  /** the <title> text, with the site's name after it unless it is there already */
  title: string;
  /** every <meta> and <link> of the head, in order */
  tags: HeadTag[];
  /** the JSON-LD graph: `{ '@context': 'https://schema.org', '@graph': [...] }` */
  graph: { '@context': string; '@graph': Record<string, unknown>[] };
  robots: string[];
  indexable: boolean;
  canonical: string;
}

export interface HeadProps {
  collection?: string;
  entry?: { id: string; data: Record<string, unknown> };
  data?: Record<string, unknown>;
  path?: string;
  title?: string;
  description?: string;
  card?: { title?: string; description?: string; image?: string };
  image?: string;
  imageAlt?: string;
  robots?: string | string[];
  canonical?: string;
  type?: 'website' | 'article';
  published?: Date | string;
  modified?: Date | string;
  tags?: string[];
  section?: string;
  author?: string;
  trail?: { name: string; path: string }[];
  sections?: unknown[];
  sectionRules?: Record<string, unknown>;
  /** the key of a section's value that switches its structured data off (`structuredData: false`); default: `head.structuredDataKey` of markstage.config, else "structuredData" */
  structuredDataKey?: string;
  jsonLd?: object[];
  titleTemplate?: string;
  /** the kind of page the #webpage node is (ContactPage, AboutPage…); WebPage by default; wins over a collection schema's page type */
  webPageType?: 'WebPage' | 'AboutPage' | 'CollectionPage' | 'ContactPage' | 'ItemPage' | 'ProfilePage';
}

/** The head settings (`social`, `organization`) of the site, read from its settings file. */
export function headSettings(cfg: unknown): Record<string, any>;
/** The model of one page's head for a normalized site config. */
export function headFor(cfg: unknown, props?: HeadProps): HeadModel;
/** The model as HTML text. */
export function headHtml(model: HeadModel): string;
export function headModel(input: Record<string, unknown>): HeadModel;
/** The page's language code for `<html lang>`: its locale's, else the head settings' page language. */
export function langOf(pagePath: string): Promise<string>;
export function siteConfig(): Promise<any>;
/** An FAQPage node from [{question, answer}], or null when there is none. */
export function faqNode(items: { question: string; answer: string }[], opts?: { url?: string }): Record<string, unknown> | null;
/** The FAQPage of an MDX entry whose collection names FAQ components (`faq`), or null. */
export function mdxFaqNode(collection: unknown, entry: { id: string; body?: string }, opts?: { url?: string; offKey?: string }): Record<string, unknown> | null;
/** A VideoObject node, or null when a required part is missing. */
export function videoNode(video: Record<string, unknown>, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | null;
/** A BreadcrumbList node from [{name, url}]. */
export function breadcrumbNode(url: string, crumbs: { name: string; url: string }[]): Record<string, unknown>;
/** The nodes a page's sections say (an FAQ, a video), by the rules that name each kind of section. */
export function sectionNodes(sections: unknown, opts?: { url?: string; rules?: Record<string, unknown>; absolute?: (src: string) => string; offKey?: string }): Record<string, unknown>[];
/** The organization node from the head settings' `organization` (the site's name when it has none). */
export function organizationNode(opts: { siteUrl: string; siteName?: string; org?: Record<string, unknown>; absolute?: (src: string) => string }): Record<string, unknown> | null;
/** The Organization's @id every page uses. */
export function orgId(siteUrl: string): string;
export function websiteNode(opts: { homeUrl: string; name: string; lang?: string; siteUrl: string }): Record<string, unknown>;
export function webPageNode(opts: Record<string, unknown>): Record<string, unknown>;
/** One graph: nodes that share an @id are merged. */
export function graphOf(nodes: (Record<string, unknown> | null | undefined)[]): { '@context': string; '@graph': Record<string, unknown>[] };
/** Nodes a page passed in: their own @context is dropped. */
export function extraNodes(items?: object[]): Record<string, unknown>[];
/** The graph as the text of a script tag (`<` escaped). */
export function jsonLdText(graph: object): string;
export function robotsList(v: unknown): string[];
export function indexable(robots: string[]): boolean;
/** An Offer node from `{name, description, url, price, priceCurrency, availability, itemOffered}`, or null when it says nothing. A node (with an `@type`) is passed through. */
export function offerNode(offer: Record<string, unknown>, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | null;
/** A price range: {lowPrice, highPrice, priceCurrency, offerCount, name, url, availability}; null with neither price nor count. */
export function aggregateOfferNode(offer: Record<string, unknown>, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | null;
/** Who a service is for: a text, {audienceType, type}, a ready node (with @type, kept as it is), an {@id}, or a list. */
export function audienceNode(audience: unknown): Record<string, unknown> | Record<string, unknown>[] | undefined;
/** How a service is reached (ServiceChannel): {name, url, phone, email, availableLanguage}, a node or a list. */
export function channelNode(channel: unknown, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | Record<string, unknown>[] | undefined;
/** One offer, or a list of them (one stays an object), or null. */
export function offersOf(offers: unknown, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | Record<string, unknown>[] | null;
/** An OfferCatalog from `{id, name, description, url, items: [{name, description, url, type, price, priceCurrency}]}`, or null without items. */
export function offerCatalogNode(catalog: Record<string, unknown>, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | null;
/** A Service from `{id, name, description, url, serviceType, provider, areaServed, image, offers, hasOfferCatalog}`, or null without a name. */
export function serviceNode(service: Record<string, unknown>, opts?: { absolute?: (src: string) => string }): Record<string, unknown> | null;
/** A service's provider: the Organization's @id, a name or a node. */
export function providerNode(provider: unknown): Record<string, unknown> | undefined;
/** Where a service is offered: a place name or country code, a list, or a node. */
export function areaNode(area: unknown): unknown;
