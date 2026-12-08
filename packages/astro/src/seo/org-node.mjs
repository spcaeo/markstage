// The Organization node of every page's structured data, from the head settings' `organization` (docs/HEAD-KIT.md
// "Organization"). Plain functions that return plain objects: no Astro, no disk. The addresses come in absolute.
import { offerCatalogNode } from '@markstage/core/seo-offers';

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const base = (siteUrl) => String(siteUrl ?? '').replace(/\/+$/, '');
/** One item stays itself, several are a list, none is undefined. */
const one = (list) => (list.length === 1 ? list[0] : list.length ? list : undefined);

/** The @id every page gives the site's organization, so search engines see one company. */
export const orgId = (siteUrl) => `${base(siteUrl)}/#organization`;

/** A postal address: the street as text or the parts of an address, with the country when the address has none. */
export function postalAddress(address, country) {
  const parts = typeof address === 'string' ? { streetAddress: address } : address && typeof address === 'object' ? address : {};
  const node = clean({ '@type': 'PostalAddress', ...parts, addressCountry: parts.addressCountry || country });
  return Object.keys(node).length > 1 ? node : undefined;
}

// a country's English name from its two-letter code (Intl, no table of our own); the code when it has none
let regions = null;
const countryName = (code) => {
  try {
    regions ??= new Intl.DisplayNames(['en'], { type: 'region' });
    const n = regions.of(code);
    return n && n !== code ? n : code;
  } catch {
    return code;
  }
};
/** A place served: a two-letter code is that Country, anything else a Place by its name. */
export const areaNode = (t) => (/^[A-Za-z]{2}$/.test(t) ? { '@type': 'Country', name: countryName(t.toUpperCase()), identifier: t.toUpperCase() } : { '@type': 'Place', name: t });

/** The number of people: a number, or a range "11-50", as a QuantitativeValue. */
function employees(v) {
  if (typeof v === 'number') return { '@type': 'QuantitativeValue', value: v };
  const m = /^(\d+)-(\d+)$/.exec(String(v ?? ''));
  return m ? { '@type': 'QuantitativeValue', minValue: Number(m[1]), maxValue: Number(m[2]) } : undefined;
}

/**
 * The Organization from the head settings (`organization`), the site's name when the settings give none.
 * With no `contactPoint` list, the email and phone make one support contact; with a list, the list is what is written
 * (the email and phone stay on the organization itself).
 */
export function organizationNode({ siteUrl, siteName, org = {}, absolute = (s) => s }) {
  const name = org.name || siteName;
  if (!name) return null;
  const contactPoints = (org.contactPoint ?? []).length
    ? org.contactPoint.map((c) => clean({ '@type': 'ContactPoint', contactType: c.contactType, telephone: c.telephone, email: c.email, url: c.url ? absolute(c.url) : undefined, areaServed: one(c.areaServed ?? []), availableLanguage: one(c.availableLanguage ?? []) }))
    : org.email || org.phone
      ? [clean({ '@type': 'ContactPoint', contactType: 'customer support', email: org.email, telephone: org.phone })]
      : undefined;
  const founders = (org.founder ?? []).map((n) => ({ '@type': 'Person', name: n }));
  const places = (org.location ?? []).map((l) => clean({ '@type': 'Place', name: l.name, address: postalAddress(l.address), telephone: l.telephone }));
  const catalog = org.hasOfferCatalog ? offerCatalogNode({ id: `${base(siteUrl)}/#offer-catalog`, name: org.hasOfferCatalog.name, items: org.hasOfferCatalog.items }, { absolute }) : null;
  return clean({
    '@type': 'Organization',
    '@id': orgId(siteUrl),
    name,
    legalName: org.legalName && org.legalName !== name ? org.legalName : undefined,
    url: `${base(siteUrl)}/`,
    logo: org.logo ? { '@type': 'ImageObject', url: absolute(org.logo) } : undefined,
    image: org.image ? { '@type': 'ImageObject', url: absolute(org.image) } : undefined,
    description: org.description,
    slogan: org.slogan,
    email: org.email,
    telephone: org.phone,
    foundingDate: org.foundingYear ? String(org.foundingYear) : undefined,
    numberOfEmployees: employees(org.numberOfEmployees),
    founder: one(founders),
    areaServed: one((org.areaServed ?? []).map(areaNode)),
    address: org.address || org.country ? postalAddress(org.address, org.country) : undefined,
    contactPoint: contactPoints,
    location: one(places),
    hasOfferCatalog: catalog ?? undefined,
    sameAs: org.sameAs,
  });
}
