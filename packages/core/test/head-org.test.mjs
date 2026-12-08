// The head kit's `organization` settings (core/src/head-org.mjs): who the site belongs to, checked in plain words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readHead } from '../src/head.mjs';
import { ORG_DEFAULTS, ORG_FIELDS } from '../src/head-org.mjs';

const EMPTY = {
  name: '',
  legalName: '',
  logo: '',
  image: '',
  description: '',
  slogan: '',
  email: '',
  phone: '',
  address: '',
  country: '',
  foundingYear: null,
  numberOfEmployees: null,
  founder: [],
  areaServed: [],
  sameAs: [],
  contactPoint: [],
  location: [],
  hasOfferCatalog: null,
};
const org = (raw) => readHead({ organization: raw });

test('with no organization settings every part is empty, and the defaults are never shared between reads', () => {
  const { head, issues } = readHead(null);
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization, EMPTY);
  head.organization.founder.push('x');
  head.organization.contactPoint.push({});
  assert.deepEqual(ORG_DEFAULTS.founder, [], 'the defaults stay as they were');
  assert.deepEqual(readHead(null).head.organization, EMPTY);
});

test('a good organization is kept; the country is upper-cased and a year typed as text is a number', () => {
  const raw = { name: 'Example Co', legalName: 'Example Co Ltd.', logo: '/logo.png', description: 'We plan.', email: 'hello@example.com', phone: '+1 555 010 0100', address: '1 Main Street, Toronto', country: 'ca', foundingYear: '2019', sameAs: ['https://www.linkedin.com/company/example', 'https://x.com/exampleco', 'https://x.com/exampleco'] };
  const { head, issues } = org(raw);
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization, { ...EMPTY, ...raw, country: 'CA', foundingYear: 2019, sameAs: ['https://www.linkedin.com/company/example', 'https://x.com/exampleco'] });
});

test('each wrong value is named in plain words and left out', () => {
  const { head, issues } = org({ name: 5, logo: 'logo.png', email: 'nobody', phone: 'call me', country: 'Canada', foundingYear: 99, sameAs: ['linkedin.com/x', 3], extra: 1 });
  const paths = issues.map((i) => i.path).sort();
  assert.deepEqual(paths, ['organization.country', 'organization.email', 'organization.extra', 'organization.foundingYear', 'organization.logo', 'organization.name', 'organization.phone', 'organization.sameAs.0', 'organization.sameAs.1']);
  assert.match(issues.find((i) => i.path === 'organization.country').message, /two-letter code/);
  assert.equal(head.organization.email, '');
  assert.equal(head.organization.foundingYear, null);
});

test('organization must be an object and sameAs a list', () => {
  assert.equal(readHead({ organization: [] }).issues[0].path, 'organization');
  assert.equal(readHead({ organization: { sameAs: 'x' } }).issues[0].path, 'organization.sameAs');
});

test('the slogan, the picture, the number of people, the founders and the area are kept', () => {
  const { head, issues } = org({ slogan: ' Ship it together. ', image: 'https://cdn.example.com/team.jpg', numberOfEmployees: '25', founder: 'Sam Example', areaServed: ['CA', 'US', 'CA', 'Greater Toronto'] });
  assert.deepEqual(issues, []);
  assert.equal(head.organization.slogan, 'Ship it together.');
  assert.equal(head.organization.image, 'https://cdn.example.com/team.jpg');
  assert.equal(head.organization.numberOfEmployees, 25);
  assert.deepEqual(head.organization.founder, ['Sam Example'], 'one name is a list of one');
  assert.deepEqual(head.organization.areaServed, ['CA', 'US', 'Greater Toronto']);
  assert.equal(org({ numberOfEmployees: '11 – 50' }).head.organization.numberOfEmployees, '11-50');
  assert.deepEqual(org({ founder: ['Sam Example', 'Kim Example'] }).head.organization.founder, ['Sam Example', 'Kim Example']);
});

test('wrong slogan, picture, people count, founders and area are named in words', () => {
  const { head, issues } = org({ slogan: 'x'.repeat(151), image: 'team.jpg', numberOfEmployees: '11-', founder: [5, 'Sam'], areaServed: { a: 1 } });
  const by = Object.fromEntries(issues.map((i) => [i.path, i.message]));
  assert.deepEqual(Object.keys(by).sort(), ['organization.areaServed', 'organization.founder.0', 'organization.image', 'organization.numberOfEmployees', 'organization.slogan']);
  assert.match(by['organization.numberOfEmployees'], /such as 25, or a range such as 11-50/);
  assert.deepEqual(head.organization.founder, ['Sam'], 'the good name stays');
  for (const bad of ['0', -3, '50-11', '5-5', 2.5, '1e3']) assert.equal(org({ numberOfEmployees: bad }).issues.length, 1, String(bad));
});

test('the address is plain text (as before) or its parts; the country can sit in either', () => {
  assert.equal(org({ address: ' 1 Main Street ' }).head.organization.address, '1 Main Street');
  const parts = { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5V 2T6', addressCountry: 'ca' };
  const { head, issues } = org({ address: parts });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization.address, { ...parts, addressCountry: 'CA' });
  assert.deepEqual(org({ address: { addressLocality: 'Toronto', postalCode: '' } }).head.organization.address, { addressLocality: 'Toronto' }, 'only the parts that are set');
  const bad = org({ address: { addressLocality: 'Toronto', city: 'x', addressCountry: 'Canada', postalCode: 5 } });
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ['organization.address.addressCountry', 'organization.address.city', 'organization.address.postalCode']);
  assert.equal(org({ address: 5 }).issues[0].path, 'organization.address');
});

test('contact points: a type and a phone or an email; languages and areas are lists; a bad one is named and left out', () => {
  const { head, issues } = org({
    contactPoint: [
      { contactType: 'sales', telephone: '+1 555 010 0101', areaServed: 'CA', availableLanguage: ['English', 'French'] },
      { contactType: 'customer support', email: 'help@example.com' },
    ],
  });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization.contactPoint, [
    { contactType: 'sales', telephone: '+1 555 010 0101', areaServed: ['CA'], availableLanguage: ['English', 'French'] },
    { contactType: 'customer support', email: 'help@example.com', areaServed: [], availableLanguage: [] },
  ]);
  const bad = org({ contactPoint: [{ contactType: 'sales' }, { telephone: '+1 555 010 0101' }, { contactType: 'x', email: 'nope' }, { contactType: 'x', phone: '1' }, 'text'] });
  const by = bad.issues.map((i) => i.path);
  assert.deepEqual(by.sort(), ['organization.contactPoint.0', 'organization.contactPoint.1.contactType', 'organization.contactPoint.2.email', 'organization.contactPoint.2', 'organization.contactPoint.3.phone', 'organization.contactPoint.3', 'organization.contactPoint.4'].sort());
  assert.match(bad.issues.find((i) => i.path === 'organization.contactPoint.0').message, /phone number, an email or a page/);
  assert.deepEqual(bad.head.organization.contactPoint, []);
  assert.equal(org({ contactPoint: 'x' }).issues[0].path, 'organization.contactPoint');
  assert.equal(org({ contactPoint: Array.from({ length: 11 }, () => ({ contactType: 'a', email: 'a@example.com' })) }).issues[0].message, 'At most 10 contact points.');
});

test('offices: each a name, a postal address and a phone; an office with no address is refused', () => {
  const { head, issues } = org({ location: [{ name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' }, { address: 'Rue 5, Paris' }] });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization.location, [
    { name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' },
    { address: { streetAddress: 'Rue 5, Paris' } },
  ]);
  const bad = org({ location: [{ name: 'No address' }, { address: {}, extra: 1 }, 7] });
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ['organization.location.0.address', 'organization.location.1.address', 'organization.location.1.extra', 'organization.location.2']);
  assert.deepEqual(bad.head.organization.location, []);
});

test('the offer catalog: items with a name, a kind, a price and a currency', () => {
  const { head, issues } = org({ hasOfferCatalog: { name: 'Our services', items: [{ name: 'SEO audit', description: 'A review.', url: '/services/seo-audit/', price: 499, priceCurrency: 'cad' }, { name: 'Widget', type: 'Product' }] } });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization.hasOfferCatalog, { name: 'Our services', items: [{ name: 'SEO audit', description: 'A review.', url: '/services/seo-audit/', price: '499', priceCurrency: 'CAD' }, { name: 'Widget', type: 'Product' }] });
  const bad = org({ hasOfferCatalog: { items: [{ description: 'no name' }, { name: 'A', price: 'ten', priceCurrency: 'dollars', type: 'Gadget', url: 'a.html' }, { name: 'B', price: 5 }], x: 1 } });
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ['organization.hasOfferCatalog.items.0.name', 'organization.hasOfferCatalog.items.1.price', 'organization.hasOfferCatalog.items.1.priceCurrency', 'organization.hasOfferCatalog.items.1.type', 'organization.hasOfferCatalog.items.1.url', 'organization.hasOfferCatalog.items.2.priceCurrency', 'organization.hasOfferCatalog.x'].sort());
  assert.deepEqual(bad.head.organization.hasOfferCatalog.items.map((i) => i.name), ['A', 'B'], 'an item with a wrong part keeps its good parts');
  assert.equal(org({ hasOfferCatalog: [] }).issues[0].path, 'organization.hasOfferCatalog');
  assert.equal(org({ hasOfferCatalog: { name: 'Empty', items: [] } }).head.organization.hasOfferCatalog, null);
});

test('every setting has its words for the editor, and every list row part too', () => {
  for (const k of Object.keys(ORG_DEFAULTS)) assert.ok(ORG_FIELDS[k]?.label && ORG_FIELDS[k]?.hint, k);
  for (const k of ['contactPoint.contactType', 'location.postalCode', 'hasOfferCatalog.items.price', 'addressLocality', 'postalCode']) assert.ok(ORG_FIELDS[k]?.label, k);
});

test('a phone at the organization’s own address, and a contact point’s page: read and checked', () => {
  const { head, issues } = org({ address: { streetAddress: '1 Main Street', telephone: '+1 555 010 0177' }, contactPoint: [{ contactType: 'sales', url: '/contact/' }, { contactType: 'support', email: 'help@example.com', url: 'https://help.example.com/' }] });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization.address, { streetAddress: '1 Main Street', telephone: '+1 555 010 0177' });
  assert.deepEqual(head.organization.contactPoint.map((c) => c.url), ['/contact/', 'https://help.example.com/']);
  const wrong = org({ address: { streetAddress: '1 Main', telephone: 'call us' }, contactPoint: [{ contactType: 'sales', url: 'javascript:alert(1)' }] });
  assert.deepEqual(wrong.issues.map((i) => i.path), ['organization.address.telephone', 'organization.contactPoint.0.url', 'organization.contactPoint.0']);
  for (const k of ['addressTelephone', 'contactPoint.url']) assert.ok(ORG_FIELDS[k]?.label && ORG_FIELDS[k]?.hint, k);
});
