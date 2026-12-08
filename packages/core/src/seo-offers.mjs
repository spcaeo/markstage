// Structured-data builders for what a site sells: Service, Offer and OfferCatalog (docs/HEAD-KIT.md "Services and
// offers"). Plain functions that return plain objects (or null when there is too little to say): no Astro, no disk. Used
// by a collection's `schema` mapping (seo-schema.mjs), by the organization's `hasOfferCatalog` and by a site that builds
// its own nodes (`serviceNode`, `offerNode`, `offerCatalogNode` from @markstage/astro/seo/data).
//
// A part that is already a schema.org node (it has an `@type`) is passed through as it is, so a site can mix its own
// nodes with plain descriptions.

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const TYPE = /^[A-Z][A-Za-z0-9]{1,40}$/;
const CURRENCY = /^[A-Za-z]{3}$/;
const PRICE = /^\d+(?:\.\d{1,4})?$/;
const AVAILABILITY = new Set(['InStock', 'OutOfStock', 'PreOrder', 'PreSale', 'SoldOut', 'LimitedAvailability', 'OnlineOnly', 'InStoreOnly', 'BackOrder', 'Discontinued']);

/** Service types whose provider is, unless the mapping says otherwise, the site's Organization. */
export const SERVICE_TYPES = Object.freeze(['Service', 'GovernmentService', 'FoodService', 'BroadcastService', 'FinancialProduct']);

/** One value or a list as the schema.org shape: one item stays itself, several are a list. */
const one = (list) => (list.length === 1 ? list[0] : list.length ? list : undefined);
const listOf = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);

/** A price as schema.org wants it (a number as text such as "49.00"), or undefined when it is not one. */
const priceOf = (v) => {
  const t = text(v).replace(/^[^\d]*(?=\d)/, '').replace(/,/g, '');
  return PRICE.test(t) ? t : undefined;
};

/** The thing an offer is for: a Service or a Product (or another type) described by name, description and address. */
function itemOf(item, { absolute = (s) => s } = {}) {
  if (typeof item === 'string') return text(item) ? { '@type': 'Service', name: text(item) } : null;
  if (!isObj(item)) return null;
  if (item['@type']) return item;
  const type = TYPE.test(item.type ?? '') ? item.type : 'Service';
  const name = text(item.name);
  if (!name) return null;
  return clean({ '@type': type, name, description: text(item.description) || undefined, url: text(item.url) ? absolute(text(item.url)) : undefined, serviceType: text(item.serviceType) || undefined });
}

/**
 * An Offer: `{name, description, url, price, priceCurrency, availability, itemOffered}`. `itemOffered` is what is sold:
 * a name, `{type: 'Service' | 'Product', name, description, url}` or a node. A price is a number or digits ("49", "49.00",
 * "$1,200"); a currency is its three letters ("USD"). Returns null when it has no name, price or item.
 */
export function offerNode(o, { absolute = (s) => s } = {}) {
  if (!isObj(o)) return null;
  if (o['@type']) return o;
  const price = priceOf(o.price);
  const currency = CURRENCY.test(text(o.priceCurrency)) ? text(o.priceCurrency).toUpperCase() : undefined;
  const availability = AVAILABILITY.has(text(o.availability)) ? `https://schema.org/${text(o.availability)}` : /^https:\/\/schema\.org\/\w+$/.test(text(o.availability)) ? text(o.availability) : undefined;
  const itemOffered = o.itemOffered === undefined ? undefined : itemOf(o.itemOffered, { absolute }) ?? undefined;
  const node = clean({
    '@type': 'Offer',
    '@id': text(o.id) || undefined,
    name: text(o.name) || undefined,
    description: text(o.description) || undefined,
    url: text(o.url) ? absolute(text(o.url)) : undefined,
    price,
    priceCurrency: price ? currency : undefined,
    availability,
    itemOffered,
  });
  return node.name || node.price || node.itemOffered ? node : null;
}

/** Offers from one description or a list: one offer stays an object, several are a list; null when none says anything. */
export function offersOf(v, opts) {
  return one(listOf(v).map((o) => offerNode(o, opts)).filter(Boolean)) ?? null;
}

/**
 * An OfferCatalog: `{id, name, description, url, items}` where each item is `{name, description, url, type, price,
 * priceCurrency}` (a service by default) or a node. Each becomes an Offer for the thing it names. Null without items.
 */
export function offerCatalogNode(c, { absolute = (s) => s } = {}) {
  if (!isObj(c)) return null;
  if (c['@type']) return c;
  const items = listOf(c.items ?? c.offers)
    .map((item) => {
      if (isObj(item) && item['@type']) return item;
      if (!isObj(item)) return offerNode({ itemOffered: item }, { absolute });
      const { price, priceCurrency, availability, id, ...thing } = item;
      return offerNode({ id, price, priceCurrency, availability, itemOffered: thing }, { absolute });
    })
    .filter(Boolean);
  if (!items.length) return null;
  return clean({ '@type': 'OfferCatalog', '@id': text(c.id) || undefined, name: text(c.name) || undefined, description: text(c.description) || undefined, url: text(c.url) ? absolute(text(c.url)) : undefined, itemListElement: items });
}

/** A provider (the Organization): an @id ("https://example.com/#organization"), a name or a node. */
export function providerNode(v) {
  if (isObj(v)) return v['@type'] || v['@id'] ? v : text(v.name) ? clean({ '@type': 'Organization', name: text(v.name), url: text(v.url) || undefined }) : undefined;
  const t = text(v);
  if (!t) return undefined;
  return /^(https?:\/\/|#)\S*$/.test(t) ? { '@id': t } : { '@type': 'Organization', name: t };
}

/** Where a service is offered: a place name or country code, a list of them, or a node. */
export function areaNode(v) {
  const list = listOf(v).map((a) => (isObj(a) ? a : text(a))).filter((a) => a !== '');
  return one(list);
}

/**
 * A Service: `{id, name, description, url, serviceType, provider, areaServed, image, offers, hasOfferCatalog}`.
 * `provider` is the Organization's @id (see orgId), its name or a node; `offers` is one offer or a list (see offerNode);
 * `hasOfferCatalog` is an OfferCatalog description or node. Null without a name.
 */
export function serviceNode(s, { absolute = (x) => x } = {}) {
  if (!isObj(s)) return null;
  if (s['@type']) return s;
  const name = text(s.name);
  if (!name) return null;
  const image = text(s.image) ? absolute(text(s.image)) : undefined;
  return clean({
    '@type': 'Service',
    '@id': text(s.id) || undefined,
    name,
    description: text(s.description) || undefined,
    url: text(s.url) ? absolute(text(s.url)) : undefined,
    serviceType: text(s.serviceType) || undefined,
    provider: providerNode(s.provider),
    areaServed: areaNode(s.areaServed),
    image: image ? { '@type': 'ImageObject', url: image } : undefined,
    offers: offersOf(s.offers, { absolute }) ?? undefined,
    hasOfferCatalog: s.hasOfferCatalog ? offerCatalogNode(s.hasOfferCatalog, { absolute }) ?? undefined : undefined,
  });
}
