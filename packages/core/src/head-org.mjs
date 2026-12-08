// The `organization` part of the head settings: who the site belongs to, for the structured data (JSON-LD) every page
// carries: one Organization node, named by the same @id on every page so search engines see one company (docs/HEAD-KIT.md
// "Organization"). Pure; head.mjs's readHead() calls readOrganization(). The parts with a shape of their own (an address,
// contact points, offices, the catalog) are read by head-org-parts.mjs.
import { EMAIL, PHONE, readAddress, readContactPoints, readEmployees, readLocations, readOfferCatalog, textList } from './head-org-parts.mjs';
import { isAddress } from './head-social.mjs';

export const ORG_DEFAULTS = Object.freeze({
  name: '',
  legalName: '',
  logo: '',
  image: '',
  description: '',
  slogan: '',
  email: '',
  phone: '',
  // the street as text, or {streetAddress, addressLocality, addressRegion, postalCode, addressCountry}
  address: '',
  country: '',
  foundingYear: null,
  // a whole number, or a range as text ("11-50")
  numberOfEmployees: null,
  founder: Object.freeze([]),
  areaServed: Object.freeze([]),
  sameAs: Object.freeze([]),
  contactPoint: Object.freeze([]),
  location: Object.freeze([]),
  hasOfferCatalog: null,
});

/** A fresh copy of the defaults, to be filled in. */
export const orgDefaults = () => structuredClone(ORG_DEFAULTS);

/** The organization keys with their words for the editor: label, hint and an example. A dotted key is a part of a list's row. */
export const ORG_FIELDS = Object.freeze({
  name: { label: 'Name', example: 'Example Co', hint: 'The company’s name as people know it. Empty: the site name is used.' },
  legalName: { label: 'Legal name', example: 'Example Co Ltd.', hint: 'The registered name, when it differs from the name above.' },
  logo: { label: 'Logo', example: '/logo.png', hint: 'A path on your site starting with /, or a full address. Search engines may show it beside your results.' },
  image: { label: 'Picture of the company', example: '/office.jpg', hint: 'A photo that shows the company, such as the team or the office. A path starting with / or a full address.' },
  description: { label: 'One-line description', example: 'Plan, track and ship work together.', hint: 'What the company does, in one sentence.' },
  slogan: { label: 'Slogan', example: 'Ship it together.', hint: 'The company’s tagline, as you use it on the site.' },
  email: { label: 'Email', example: 'hello@example.com', hint: 'A public contact address, if you want one in your structured data.' },
  phone: { label: 'Phone', example: '+1 555 010 0100', hint: 'A public phone number, with the country code.' },
  address: { label: 'Street address', example: '1 Main Street', hint: 'The street and number, as you would write them on an envelope.' },
  addressLocality: { label: 'City', example: 'Toronto', hint: 'The city or town.' },
  addressRegion: { label: 'Province or state', example: 'ON', hint: 'The province, state or region.' },
  postalCode: { label: 'Postal code', example: 'M5V 2T6', hint: 'The postal or ZIP code.' },
  addressTelephone: { label: 'Phone at this address', example: '+1 555 010 0100', hint: 'The number that rings at this address, if it differs from the phone above. It is written inside the address.' },
  country: { label: 'Country', example: 'CA', hint: 'The country’s two-letter code.' },
  foundingYear: { label: 'Year founded', example: '2019', hint: 'Four digits.' },
  numberOfEmployees: { label: 'Number of people', example: '25', hint: 'How many people work there: a number such as 25, or a range such as 11-50.' },
  founder: { label: 'Founders', example: 'Sam Example', hint: 'The people who founded the company, one name per line.' },
  areaServed: { label: 'Where you work', example: 'CA', hint: 'The countries or places you serve, one per line: a country’s two-letter code (CA) is written as that country, anything else (Greater Toronto Area) as a place.' },
  sameAs: { label: 'Profile links', example: 'https://www.linkedin.com/company/example', hint: 'The company’s pages on other sites (LinkedIn, X, YouTube), one address per line.' },
  contactPoint: { label: 'Contact points', example: '', hint: 'Who to reach for what: support, sales and so on. When you add one here, it replaces the single support contact made from the email and phone above.' },
  'contactPoint.contactType': { label: 'Type', example: 'customer support', hint: 'What this contact is for: customer support, sales, billing …' },
  'contactPoint.telephone': { label: 'Phone', example: '+1 555 010 0100', hint: 'With the country code. A contact point needs a phone or an email.' },
  'contactPoint.email': { label: 'Email', example: 'sales@example.com', hint: 'A public address for this contact.' },
  'contactPoint.url': { label: 'Page', example: '/contact/', hint: 'The page to reach this contact on, such as a contact form: a path starting with / or a full address.' },
  'contactPoint.areaServed': { label: 'Where', example: 'CA, US', hint: 'The countries this contact answers for, separated by commas.' },
  'contactPoint.availableLanguage': { label: 'Languages', example: 'English, French', hint: 'The languages spoken, separated by commas.' },
  location: { label: 'Offices', example: '', hint: 'Each place where the company has an office.' },
  'location.name': { label: 'Name', example: 'Toronto office', hint: 'What you call this office.' },
  'location.streetAddress': { label: 'Street address', example: '1 Main Street', hint: 'The street and number.' },
  'location.addressLocality': { label: 'City', example: 'Toronto', hint: 'The city or town.' },
  'location.addressRegion': { label: 'Province or state', example: 'ON', hint: 'The province, state or region.' },
  'location.postalCode': { label: 'Postal code', example: 'M5V 2T6', hint: 'The postal or ZIP code.' },
  'location.addressCountry': { label: 'Country', example: 'CA', hint: 'The country’s two-letter code.' },
  'location.telephone': { label: 'Phone', example: '+1 555 010 0100', hint: 'The office’s own number, if it has one.' },
  hasOfferCatalog: { label: 'What you offer', example: '', hint: 'The services or products you sell, as a list search engines can read.' },
  'hasOfferCatalog.name': { label: 'Catalog name', example: 'Our services', hint: 'A name for the list.' },
  'hasOfferCatalog.items.name': { label: 'Name', example: 'SEO audit', hint: 'The service or product.' },
  'hasOfferCatalog.items.description': { label: 'Description', example: 'A full review of your site.', hint: 'One sentence.' },
  'hasOfferCatalog.items.url': { label: 'Page', example: '/services/seo-audit/', hint: 'Where it is described: a path starting with / or a full address.' },
  'hasOfferCatalog.items.type': { label: 'Kind', example: 'Service', hint: 'A service or a product.' },
  'hasOfferCatalog.items.price': { label: 'Price', example: '499', hint: 'A number, with no currency sign. Leave it empty when the price varies.' },
  'hasOfferCatalog.items.priceCurrency': { label: 'Currency', example: 'CAD', hint: 'The three letters of the currency: USD, CAD, EUR …' },
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `raw` (the file's `organization`) checked into `org` (a copy of the defaults, updated); problems go to `bad(path, message)`. */
export function readOrganization(raw, org, bad) {
  if (raw === undefined) return;
  if (!isObj(raw)) return bad('organization', 'organization must be an object.');
  for (const k of Object.keys(raw)) if (!(k in ORG_DEFAULTS)) bad(`organization.${k}`, `“${k}” is not an organization setting (${Object.keys(ORG_DEFAULTS).join(', ')}).`);
  const text = (k, max, test, wrong) => {
    const v = raw[k];
    if (v === undefined || v === null) return;
    if (typeof v !== 'string') return void bad(`organization.${k}`, `${ORG_FIELDS[k].label} must be text.`);
    const t = v.trim();
    if (!t) return;
    if (t.length > max) return void bad(`organization.${k}`, `${ORG_FIELDS[k].label} is longer than ${max} characters.`);
    if (test && !test(t)) return void bad(`organization.${k}`, wrong);
    org[k] = k === 'country' ? t.toUpperCase() : t;
  };
  const picture = 'must be a path on your site that starts with / or a full address that starts with https://.';
  text('name', 100);
  text('legalName', 150);
  text('logo', 500, isAddress, `The logo ${picture}`);
  text('image', 500, isAddress, `The picture of the company ${picture}`);
  text('description', 300);
  text('slogan', 150);
  text('email', 120, (t) => EMAIL.test(t), 'The email is not an address such as hello@example.com.');
  text('phone', 30, (t) => PHONE.test(t), 'The phone number may hold digits, spaces, + ( ) . and - only.');
  const address = readAddress(raw.address, 'organization.address', bad, { asText: true });
  if (address) org.address = address;
  text('country', 40, (t) => /^[A-Za-z]{2}$/.test(t), 'The country is its two-letter code, such as CA or US.');
  if (raw.foundingYear !== undefined && raw.foundingYear !== null && raw.foundingYear !== '') {
    const y = typeof raw.foundingYear === 'string' && /^\d{4}$/.test(raw.foundingYear.trim()) ? Number(raw.foundingYear) : raw.foundingYear;
    if (Number.isInteger(y) && y >= 1000 && y <= 2999) org.foundingYear = y;
    else bad('organization.foundingYear', 'The year founded is four digits, such as 2019.');
  }
  org.numberOfEmployees = readEmployees(raw.numberOfEmployees, bad);
  org.founder = textList(raw.founder, 'organization.founder', 'A founder’s name', { max: 100, limit: 10 }, bad);
  org.areaServed = textList(raw.areaServed, 'organization.areaServed', 'A place served', { max: 60, limit: 30 }, bad);
  if (raw.sameAs !== undefined) {
    if (!Array.isArray(raw.sameAs)) bad('organization.sameAs', 'sameAs must be a list of web addresses.');
    else {
      const out = [];
      raw.sameAs.forEach((u, i) => {
        if (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) && isAddress(u.trim())) {
          if (!out.includes(u.trim())) out.push(u.trim());
        } else bad(`organization.sameAs.${i}`, `“${u}” is not a web address that starts with https://.`);
      });
      if (out.length > 20) bad('organization.sameAs', 'At most 20 profile links.');
      else org.sameAs = out;
    }
  }
  org.contactPoint = readContactPoints(raw.contactPoint, bad);
  org.location = readLocations(raw.location, bad);
  org.hasOfferCatalog = readOfferCatalog(raw.hasOfferCatalog, bad);
}
