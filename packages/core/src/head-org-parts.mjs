// The parts of the `organization` settings that have a shape of their own: a postal address, contact points, offices and
// the catalog of what the company offers (docs/HEAD-KIT.md "Organization"). Pure; head-org.mjs's readOrganization()
// calls them. Each reader takes the raw value, the place in the file for the messages and `bad(path, message)`, and gives
// back the checked value (or undefined when there is nothing usable); a wrong part is named in plain words and left out.
import { isAddress } from './head-social.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
export const PHONE = /^[+()0-9][0-9 ()+.-]{4,28}$/;
const COUNTRY = /^[A-Za-z]{2}$/;
const CURRENCY = /^[A-Za-z]{3}$/;

/** The parts of a postal address and the longest each may be. */
export const ADDRESS_PARTS = Object.freeze({ streetAddress: 200, addressLocality: 100, addressRegion: 100, postalCode: 20, addressCountry: 2, telephone: 30 });

const ADDRESS_LABELS = { streetAddress: 'The street', addressLocality: 'The city', addressRegion: 'The region', postalCode: 'The postal code', addressCountry: 'The country', telephone: 'The phone number at this address' };

/** The keys a contact point may have. */
export const CONTACT_KEYS = Object.freeze(['contactType', 'telephone', 'email', 'url', 'areaServed', 'availableLanguage']);
export const OFFER_KEYS = Object.freeze(['name', 'description', 'url', 'type', 'price', 'priceCurrency']);

/** A text value trimmed, '' when it is not text. */
const trimmed = (v) => (typeof v === 'string' ? v.trim() : '');

/** A text value within `max` characters, else a message and ''. */
function text(v, at, label, max, bad) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') {
    bad(at, `${label} must be text.`);
    return '';
  }
  const t = v.trim();
  if (t.length > max) {
    bad(at, `${label} is longer than ${max} characters.`);
    return '';
  }
  return t;
}

/** A list of short texts (one text is a list of one): checked, deduplicated, at most `limit`. */
export function textList(v, at, label, { max = 100, limit = 20 } = {}, bad) {
  if (v === undefined || v === null || v === '') return [];
  const list = Array.isArray(v) ? v : [v];
  const out = [];
  list.forEach((one, i) => {
    const t = text(one, Array.isArray(v) ? `${at}.${i}` : at, label, max, bad);
    if (t && !out.includes(t)) out.push(t);
  });
  if (out.length > limit) {
    bad(at, `${label}: at most ${limit}.`);
    return out.slice(0, limit);
  }
  return out;
}

/**
 * A postal address: the plain text of a street (`asText`, for the organization's own `address`) or `{streetAddress,
 * addressLocality, addressRegion, postalCode, addressCountry}`. Gives the text, the object with only its set parts, or
 * undefined. A text is turned into `{streetAddress}` unless `asText` allows it as it is.
 */
export function readAddress(v, at, bad, { asText = false } = {}) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'string') {
    const t = text(v, at, 'The address', 200, bad);
    return t ? (asText ? t : { streetAddress: t }) : undefined;
  }
  if (!isObj(v)) {
    bad(at, 'The address is text, or an object with streetAddress, addressLocality, addressRegion, postalCode and addressCountry.');
    return undefined;
  }
  for (const k of Object.keys(v)) if (!(k in ADDRESS_PARTS)) bad(`${at}.${k}`, `“${k}” is not a part of an address (${Object.keys(ADDRESS_PARTS).join(', ')}).`);
  const out = {};
  for (const [k, max] of Object.entries(ADDRESS_PARTS)) {
    const t = text(v[k], `${at}.${k}`, ADDRESS_LABELS[k], k === 'addressCountry' ? 40 : max, bad);
    if (!t) continue;
    if (k === 'addressCountry' && !COUNTRY.test(t)) bad(`${at}.${k}`, 'The country is its two-letter code, such as CA or US.');
    else if (k === 'telephone' && !PHONE.test(t)) bad(`${at}.${k}`, 'The phone number may hold digits, spaces, + ( ) . and - only.');
    else out[k] = k === 'addressCountry' ? t.toUpperCase() : t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A phone number or email as typed, checked; '' when absent or wrong. */
function contact(v, at, kind, bad) {
  const t = text(v, at, kind === 'email' ? 'The email' : 'The phone number', kind === 'email' ? 120 : 30, bad);
  if (!t) return '';
  if (kind === 'email' ? !EMAIL.test(t) : !PHONE.test(t)) {
    bad(at, kind === 'email' ? 'The email is not an address such as hello@example.com.' : 'The phone number may hold digits, spaces, + ( ) . and - only.');
    return '';
  }
  return t;
}

/** The contact points: `[{contactType, telephone?, email?, areaServed: [], availableLanguage: []}]`. */
export function readContactPoints(raw, bad) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    bad('organization.contactPoint', 'contactPoint must be a list of contact points.');
    return [];
  }
  const out = [];
  raw.slice(0, 10).forEach((c, i) => {
    const at = `organization.contactPoint.${i}`;
    if (!isObj(c)) return bad(at, 'Each contact point must be an object (contactType, telephone, email).');
    for (const k of Object.keys(c)) if (!CONTACT_KEYS.includes(k)) bad(`${at}.${k}`, `“${k}” is not a contact point setting (${CONTACT_KEYS.join(', ')}).`);
    const contactType = text(c.contactType, `${at}.contactType`, 'The contact type', 60, bad);
    const telephone = contact(c.telephone, `${at}.telephone`, 'phone', bad);
    const email = contact(c.email, `${at}.email`, 'email', bad);
    // the page to reach this contact on (a contact form, a booking page): a path on the site or a full https address
    let url = text(c.url, `${at}.url`, 'The page', 500, bad);
    if (url && !isAddress(url)) {
      bad(`${at}.url`, 'The page must be a path on your site that starts with / or a full address that starts with https://.');
      url = '';
    }
    if (!contactType) return bad(`${at}.contactType`, 'A contact point needs a type, such as “customer support” or “sales”.');
    if (!telephone && !email && !url) return bad(at, 'A contact point needs a phone number, an email or a page.');
    out.push({
      contactType,
      ...(telephone ? { telephone } : {}),
      ...(email ? { email } : {}),
      ...(url ? { url } : {}),
      areaServed: textList(c.areaServed, `${at}.areaServed`, 'The area served', { max: 60 }, bad),
      availableLanguage: textList(c.availableLanguage, `${at}.availableLanguage`, 'The language', { max: 40 }, bad),
    });
  });
  if (raw.length > 10) bad('organization.contactPoint', 'At most 10 contact points.');
  return out;
}

/** The offices: `[{name?, address: {…}, telephone?}]`, each a Place with a postal address. */
export function readLocations(raw, bad) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    bad('organization.location', 'location must be a list of offices.');
    return [];
  }
  const out = [];
  raw.slice(0, 30).forEach((l, i) => {
    const at = `organization.location.${i}`;
    if (!isObj(l)) return bad(at, 'Each office must be an object (name, address, telephone).');
    for (const k of Object.keys(l)) if (!['name', 'address', 'telephone'].includes(k)) bad(`${at}.${k}`, `“${k}” is not an office setting (name, address, telephone).`);
    const address = readAddress(l.address, `${at}.address`, bad);
    if (!address) return bad(`${at}.address`, 'An office needs an address (a street, a city, or both).');
    const name = text(l.name, `${at}.name`, 'The office name', 100, bad);
    const telephone = contact(l.telephone, `${at}.telephone`, 'phone', bad);
    out.push({ ...(name ? { name } : {}), address, ...(telephone ? { telephone } : {}) });
  });
  if (raw.length > 30) bad('organization.location', 'At most 30 offices.');
  return out;
}

/** What the company offers: `{name?, items: [{name, description?, url?, type?, price?, priceCurrency?}]}`, or null. */
export function readOfferCatalog(raw, bad) {
  if (raw === undefined || raw === null) return null;
  const at = 'organization.hasOfferCatalog';
  if (!isObj(raw)) {
    bad(at, 'hasOfferCatalog must be an object with a name and a list of items.');
    return null;
  }
  for (const k of Object.keys(raw)) if (!['name', 'items'].includes(k)) bad(`${at}.${k}`, `“${k}” is not a catalog setting (name, items).`);
  const name = text(raw.name, `${at}.name`, 'The catalog name', 100, bad);
  if (raw.items !== undefined && !Array.isArray(raw.items)) {
    bad(`${at}.items`, 'items must be a list of services or products.');
    return null;
  }
  const items = [];
  (raw.items ?? []).slice(0, 50).forEach((o, i) => {
    const p = `${at}.items.${i}`;
    if (!isObj(o)) return bad(p, 'Each item must be an object (name, description, url, price).');
    for (const k of Object.keys(o)) if (!OFFER_KEYS.includes(k)) bad(`${p}.${k}`, `“${k}” is not an item setting (${OFFER_KEYS.join(', ')}).`);
    const itemName = text(o.name, `${p}.name`, 'The item name', 100, bad);
    if (!itemName) return bad(`${p}.name`, 'Each item needs a name.');
    const item = { name: itemName };
    const description = text(o.description, `${p}.description`, 'The description', 300, bad);
    if (description) item.description = description;
    const url = text(o.url, `${p}.url`, 'The address', 500, bad);
    if (url) {
      if (isAddress(url)) item.url = url;
      else bad(`${p}.url`, 'The address must be a path on your site that starts with / or a full address that starts with https://.');
    }
    if (o.type !== undefined && o.type !== null && o.type !== '') {
      if (o.type === 'Service' || o.type === 'Product') item.type = o.type;
      else bad(`${p}.type`, 'The type is Service or Product.');
    }
    if (o.price !== undefined && o.price !== null && o.price !== '') {
      const price = typeof o.price === 'number' ? String(o.price) : trimmed(o.price).replace(/,/g, '');
      if (/^\d+(\.\d{1,4})?$/.test(price)) item.price = price;
      else bad(`${p}.price`, 'The price is a number such as 49 or 49.00.');
    }
    if (o.priceCurrency !== undefined && o.priceCurrency !== null && o.priceCurrency !== '') {
      if (typeof o.priceCurrency === 'string' && CURRENCY.test(o.priceCurrency.trim())) item.priceCurrency = o.priceCurrency.trim().toUpperCase();
      else bad(`${p}.priceCurrency`, 'The currency is its three letters, such as USD or CAD.');
    }
    if (item.price && !item.priceCurrency) bad(`${p}.priceCurrency`, 'A price needs its currency (USD, CAD …).');
    items.push(item);
  });
  if (Array.isArray(raw.items) && raw.items.length > 50) bad(`${at}.items`, 'At most 50 items.');
  return items.length ? { ...(name ? { name } : {}), items } : null;
}

/** The number of people: a whole number, or a range such as "11-50" (as text); null when absent or wrong. */
export function readEmployees(v, bad) {
  if (v === undefined || v === null || v === '') return null;
  const at = 'organization.numberOfEmployees';
  if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim()))) {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= 10_000_000) return n;
  } else if (typeof v === 'string') {
    const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(v.trim());
    if (m && Number(m[1]) >= 1 && Number(m[1]) < Number(m[2]) && Number(m[2]) <= 10_000_000) return `${Number(m[1])}-${Number(m[2])}`;
  }
  bad(at, 'The number of people is a whole number such as 25, or a range such as 11-50.');
  return null;
}
