// The `organization` part of the head settings: who the site belongs to, for the structured data (JSON-LD) every page
// carries: one Organization node, named by the same @id on every page so search engines see one company (docs/HEAD-KIT.md
// "Organization"). Pure; head.mjs's readHead() calls readOrganization().
import { isAddress } from './head-social.mjs';

export const ORG_DEFAULTS = Object.freeze({
  name: '',
  legalName: '',
  logo: '',
  description: '',
  email: '',
  phone: '',
  address: '',
  country: '',
  foundingYear: null,
  sameAs: Object.freeze([]),
});

/** The organization keys with their words for the editor: label, hint and an example. */
export const ORG_FIELDS = Object.freeze({
  name: { label: 'Name', example: 'Example Co', hint: 'The company’s name as people know it. Empty: the site name is used.' },
  legalName: { label: 'Legal name', example: 'Example Co Ltd.', hint: 'The registered name, when it differs from the name above.' },
  logo: { label: 'Logo', example: '/logo.png', hint: 'A path on your site starting with /, or a full address. Search engines may show it beside your results.' },
  description: { label: 'One-line description', example: 'Plan, track and ship work together.', hint: 'What the company does, in one sentence.' },
  email: { label: 'Email', example: 'hello@example.com', hint: 'A public contact address, if you want one in your structured data.' },
  phone: { label: 'Phone', example: '+1 555 010 0100', hint: 'A public phone number, with the country code.' },
  address: { label: 'Street address', example: '1 Main Street, Toronto', hint: 'Street and city, as you would write them on an envelope.' },
  country: { label: 'Country', example: 'CA', hint: 'The country’s two-letter code.' },
  foundingYear: { label: 'Year founded', example: '2019', hint: 'Four digits.' },
  sameAs: { label: 'Profile links', example: 'https://www.linkedin.com/company/example', hint: 'The company’s pages on other sites (LinkedIn, X, YouTube), one address per line.' },
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const PHONE = /^[+()0-9][0-9 ()+.-]{4,28}$/;
const COUNTRY = /^[A-Za-z]{2}$/;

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
  text('name', 100);
  text('legalName', 150);
  text('logo', 500, isAddress, 'The logo must be a path on your site that starts with / or a full address that starts with https://.');
  text('description', 300);
  text('email', 120, (t) => EMAIL.test(t), 'The email is not an address such as hello@example.com.');
  text('phone', 30, (t) => PHONE.test(t), 'The phone number may hold digits, spaces, + ( ) . and - only.');
  text('address', 200);
  text('country', 40, (t) => COUNTRY.test(t), 'The country is its two-letter code, such as CA or US.');
  if (raw.foundingYear !== undefined && raw.foundingYear !== null && raw.foundingYear !== '') {
    const y = typeof raw.foundingYear === 'string' && /^\d{4}$/.test(raw.foundingYear.trim()) ? Number(raw.foundingYear) : raw.foundingYear;
    if (Number.isInteger(y) && y >= 1000 && y <= 2999) org.foundingYear = y;
    else bad('organization.foundingYear', 'The year founded is four digits, such as 2019.');
  }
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
}
