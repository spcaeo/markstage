// The Organization part's draft: the file's `organization` as flat text fields (lists of names or addresses as lines of
// text, contact points, offices and catalog items as rows of text), and back to only what is set (no DOM: tested alone).
import type { HeadDoc, Raw } from './doc';

export interface ContactDraft {
  contactType: string;
  telephone: string;
  email: string;
  /** the page to reach this contact on */
  url: string;
  /** places, separated by commas */
  areaServed: string;
  /** languages, separated by commas */
  availableLanguage: string;
}
export interface OfficeDraft {
  name: string;
  streetAddress: string;
  addressLocality: string;
  addressRegion: string;
  postalCode: string;
  addressCountry: string;
  telephone: string;
}
export interface OfferDraft {
  name: string;
  description: string;
  url: string;
  /** '' (a service), 'Service' or 'Product' */
  type: string;
  price: string;
  priceCurrency: string;
}

export interface OrgDraft {
  name: string;
  legalName: string;
  logo: string;
  image: string;
  description: string;
  slogan: string;
  email: string;
  phone: string;
  /** the street */
  address: string;
  addressLocality: string;
  addressRegion: string;
  postalCode: string;
  /** the phone that rings at the address (PostalAddress telephone) */
  addressTelephone: string;
  country: string;
  foundingYear: string;
  numberOfEmployees: string;
  /** one name per line */
  founder: string;
  /** one place per line */
  areaServed: string;
  /** one address per line */
  sameAs: string;
  contactPoint: ContactDraft[];
  location: OfficeDraft[];
  catalogName: string;
  catalogItems: OfferDraft[];
}

export const blankContact = (): ContactDraft => ({ contactType: '', telephone: '', email: '', url: '', areaServed: '', availableLanguage: '' });
export const blankOffice = (): OfficeDraft => ({ name: '', streetAddress: '', addressLocality: '', addressRegion: '', postalCode: '', addressCountry: '', telephone: '' });
export const blankOffer = (): OfferDraft => ({ name: '', description: '', url: '', type: '', price: '', priceCurrency: '' });

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export const orgDraftOf = (doc: HeadDoc): OrgDraft => {
  const o = doc.head!.organization;
  const a = typeof o.address === 'string' ? { streetAddress: o.address } : (o.address ?? {});
  return {
    name: o.name,
    legalName: o.legalName,
    logo: o.logo,
    image: o.image ?? '',
    description: o.description,
    slogan: o.slogan ?? '',
    email: o.email,
    phone: o.phone,
    address: s(a.streetAddress),
    addressLocality: s(a.addressLocality),
    addressRegion: s(a.addressRegion),
    postalCode: s(a.postalCode),
    addressTelephone: s(a.telephone),
    country: o.country || s(a.addressCountry),
    foundingYear: o.foundingYear ? String(o.foundingYear) : '',
    numberOfEmployees: o.numberOfEmployees ? String(o.numberOfEmployees) : '',
    founder: (o.founder ?? []).join('\n'),
    areaServed: (o.areaServed ?? []).join('\n'),
    sameAs: o.sameAs.join('\n'),
    contactPoint: (o.contactPoint ?? []).map((c) => ({ contactType: c.contactType, telephone: c.telephone ?? '', email: c.email ?? '', url: c.url ?? '', areaServed: c.areaServed.join(', '), availableLanguage: c.availableLanguage.join(', ') })),
    location: (o.location ?? []).map((l) => ({ name: l.name ?? '', streetAddress: s(l.address.streetAddress), addressLocality: s(l.address.addressLocality), addressRegion: s(l.address.addressRegion), postalCode: s(l.address.postalCode), addressCountry: s(l.address.addressCountry), telephone: l.telephone ?? '' })),
    catalogName: o.hasOfferCatalog?.name ?? '',
    catalogItems: (o.hasOfferCatalog?.items ?? []).map((i) => ({ name: i.name, description: i.description ?? '', url: i.url ?? '', type: i.type ?? '', price: i.price ?? '', priceCurrency: i.priceCurrency ?? '' })),
  };
};

const TEXT = ['name', 'legalName', 'logo', 'image', 'description', 'slogan', 'email', 'phone', 'country'] as const;
const lines = (v: string) => v.split('\n').map((l) => l.trim()).filter(Boolean);
const commas = (v: string) => v.split(',').map((l) => l.trim()).filter(Boolean);
/** The row's set parts only (text, trimmed). */
const set = (row: Record<string, string>): Raw => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));

/** The file's `organization` for a draft: only what is set (the year as a number when it is four digits); null when nothing is. */
export function orgRaw(d: OrgDraft): Raw | null {
  const out: Raw = {};
  for (const k of TEXT) if (d[k].trim()) out[k] = d[k].trim();
  const year = d.foundingYear.trim();
  if (year) out.foundingYear = /^\d{4}$/.test(year) ? Number(year) : year;
  const people = d.numberOfEmployees.trim();
  if (people) out.numberOfEmployees = /^\d+$/.test(people) ? Number(people) : people;
  // the street alone stays plain text, as it always was; with a city, region, postal code or phone it is the parts of an address
  const parts = set({ streetAddress: d.address, addressLocality: d.addressLocality, addressRegion: d.addressRegion, postalCode: d.postalCode, telephone: d.addressTelephone });
  if (Object.keys(parts).length === 1 && parts.streetAddress) out.address = parts.streetAddress;
  else if (Object.keys(parts).length) out.address = parts;
  for (const k of ['founder', 'areaServed', 'sameAs'] as const) {
    const list = lines(d[k]);
    if (list.length) out[k] = list;
  }
  const contacts = d.contactPoint
    .map((c) => ({ ...set({ contactType: c.contactType, telephone: c.telephone, email: c.email, url: c.url }), ...(commas(c.areaServed).length ? { areaServed: commas(c.areaServed) } : {}), ...(commas(c.availableLanguage).length ? { availableLanguage: commas(c.availableLanguage) } : {}) }))
    .filter((c) => Object.keys(c).length);
  if (contacts.length) out.contactPoint = contacts;
  const offices = d.location
    .map((l) => {
      const address = set({ streetAddress: l.streetAddress, addressLocality: l.addressLocality, addressRegion: l.addressRegion, postalCode: l.postalCode, addressCountry: l.addressCountry });
      return { ...set({ name: l.name }), ...(Object.keys(address).length ? { address } : {}), ...set({ telephone: l.telephone }) };
    })
    .filter((l) => Object.keys(l).length);
  if (offices.length) out.location = offices;
  const items = d.catalogItems.map((i) => set({ name: i.name, description: i.description, url: i.url, type: i.type, price: i.price, priceCurrency: i.priceCurrency })).filter((i) => Object.keys(i).length);
  if (items.length || d.catalogName.trim()) out.hasOfferCatalog = { ...set({ name: d.catalogName }), items };
  return Object.keys(out).length ? out : null;
}
