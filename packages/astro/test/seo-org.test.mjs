// The Organization node (src/seo/org-node.mjs) from the head settings, and how a site's own node for the same @id is merged
// into it (graphOf in src/seo/jsonld.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readHead } from '@markstage/core/head';
import { normalizeConfig } from '../src/config.mjs';
import { graphOf, headFor, organizationNode, orgId } from '../src/seo/index.mjs';

const SITE = 'https://www.example.com';
const abs = (s) => (s.startsWith('/') ? `${SITE}${s}` : s);
const orgOf = (raw) => {
  const { head, issues } = readHead({ organization: raw });
  assert.deepEqual(issues, []);
  return head.organization;
};
const node = (raw, siteName = 'Example') => organizationNode({ siteUrl: SITE, siteName, org: orgOf(raw), absolute: abs });

test('the settings with only the old keys give the node they always gave', () => {
  const n = node({ name: 'Example Co', logo: '/logo.png', email: 'hello@example.com', phone: '+1 555 010 0100', address: '1 Main Street', country: 'CA', foundingYear: 2019, sameAs: ['https://x.com/exampleco'] });
  assert.deepEqual(n, {
    '@type': 'Organization',
    '@id': `${SITE}/#organization`,
    name: 'Example Co',
    url: `${SITE}/`,
    logo: { '@type': 'ImageObject', url: `${SITE}/logo.png` },
    email: 'hello@example.com',
    telephone: '+1 555 010 0100',
    foundingDate: '2019',
    address: { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressCountry: 'CA' },
    contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer support', email: 'hello@example.com', telephone: '+1 555 010 0100' }],
    sameAs: ['https://x.com/exampleco'],
  });
});

test('every new setting is written: slogan, people, picture, founders, area, address parts, contacts, offices, catalog', () => {
  const n = node({
    name: 'Example Co',
    slogan: 'Ship it together.',
    image: '/team.jpg',
    numberOfEmployees: '11-50',
    founder: ['Sam Example', 'Kim Example'],
    areaServed: ['CA', 'US'],
    address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5V 2T6' },
    country: 'ca',
    contactPoint: [
      { contactType: 'sales', telephone: '+1 555 010 0101', email: 'sales@example.com', areaServed: ['CA', 'US'], availableLanguage: ['English', 'French'] },
      { contactType: 'support', email: 'help@example.com' },
    ],
    location: [{ name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' }, { address: { addressLocality: 'Paris', addressCountry: 'FR' } }],
    hasOfferCatalog: { name: 'Our services', items: [{ name: 'SEO audit', url: '/services/seo-audit/', price: 499, priceCurrency: 'CAD' }] },
  });
  assert.equal(n.slogan, 'Ship it together.');
  assert.deepEqual(n.image, { '@type': 'ImageObject', url: `${SITE}/team.jpg` });
  assert.deepEqual(n.numberOfEmployees, { '@type': 'QuantitativeValue', minValue: 11, maxValue: 50 });
  assert.deepEqual(n.founder, [{ '@type': 'Person', name: 'Sam Example' }, { '@type': 'Person', name: 'Kim Example' }]);
  assert.deepEqual(n.areaServed, [{ '@type': 'Country', name: 'Canada', identifier: 'CA' }, { '@type': 'Country', name: 'United States', identifier: 'US' }], 'places, not bare codes');
  assert.deepEqual(n.address, { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5V 2T6', addressCountry: 'CA' }, 'the country comes from the country setting when the address has none');
  assert.deepEqual(n.contactPoint, [
    { '@type': 'ContactPoint', contactType: 'sales', telephone: '+1 555 010 0101', email: 'sales@example.com', areaServed: ['CA', 'US'], availableLanguage: ['English', 'French'] },
    { '@type': 'ContactPoint', contactType: 'support', email: 'help@example.com' },
  ]);
  assert.deepEqual(n.location, [
    { '@type': 'Place', name: 'Toronto office', address: { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' },
    { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: 'Paris', addressCountry: 'FR' } },
  ]);
  assert.equal(n.hasOfferCatalog['@type'], 'OfferCatalog');
  assert.equal(n.hasOfferCatalog['@id'], `${SITE}/#offer-catalog`);
  assert.deepEqual(n.hasOfferCatalog.itemListElement, [{ '@type': 'Offer', price: '499', priceCurrency: 'CAD', itemOffered: { '@type': 'Service', name: 'SEO audit', url: `${SITE}/services/seo-audit/` } }]);
  assert.equal(organizationNode({ siteUrl: SITE, org: orgOf({ numberOfEmployees: 25 }), siteName: 'E' }).numberOfEmployees.value, 25);
  assert.deepEqual(organizationNode({ siteUrl: SITE, org: orgOf({ founder: 'Sam' }), siteName: 'E' }).founder, { '@type': 'Person', name: 'Sam' }, 'one founder is one Person');
});

test('areas served are places: a two-letter code is that Country, a name a Place; one stays one node', () => {
  assert.deepEqual(node({ areaServed: ['ca', 'Greater Toronto Area'] }).areaServed, [{ '@type': 'Country', name: 'Canada', identifier: 'CA' }, { '@type': 'Place', name: 'Greater Toronto Area' }]);
  assert.deepEqual(node({ areaServed: ['GB'] }).areaServed, { '@type': 'Country', name: 'United Kingdom', identifier: 'GB' });
});

test('a contact point’s page (url) is written as a full address; a contact may have only a page', () => {
  const n = node({ contactPoint: [{ contactType: 'sales', url: '/contact/' }, { contactType: 'support', email: 'help@example.com', url: 'https://help.example.com/' }] });
  assert.deepEqual(n.contactPoint, [
    { '@type': 'ContactPoint', contactType: 'sales', url: `${SITE}/contact/` },
    { '@type': 'ContactPoint', contactType: 'support', email: 'help@example.com', url: 'https://help.example.com/' },
  ]);
});

test('the phone at the organization’s own address is written inside its PostalAddress', () => {
  const n = node({ phone: '+1 555 010 0100', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', telephone: '+1 555 010 0177' }, country: 'CA' });
  assert.deepEqual(n.address, { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressLocality: 'Toronto', telephone: '+1 555 010 0177', addressCountry: 'CA' });
  assert.equal(n.telephone, '+1 555 010 0100', 'the organization’s own phone stays');
});

test('a contact point list replaces the one made from the email and phone, which stay on the organization', () => {
  const n = node({ email: 'hello@example.com', phone: '+1 555 010 0100', contactPoint: [{ contactType: 'sales', email: 'sales@example.com' }] });
  assert.equal(n.email, 'hello@example.com');
  assert.equal(n.telephone, '+1 555 010 0100');
  assert.deepEqual(n.contactPoint, [{ '@type': 'ContactPoint', contactType: 'sales', email: 'sales@example.com' }]);
});

const ID = orgId(SITE);
const settingsNode = () => node({ name: 'Example Co', email: 'hello@example.com', phone: '+1 555 010 0100', sameAs: ['https://x.com/exampleco'] });

test('merge: a site’s own node for the same @id keeps its richer contact points; the phone no longer overrides them', () => {
  const own = {
    '@type': 'Organization',
    '@id': ID,
    contactPoint: [
      { '@type': 'ContactPoint', contactType: 'sales', telephone: '+1 555 010 0199', areaServed: 'US', availableLanguage: ['English', 'French'] },
      { '@type': 'ContactPoint', contactType: 'support', email: 'help@example.com' },
    ],
    sameAs: ['https://www.linkedin.com/company/example'],
    knowsAbout: ['Astro', 'SEO'],
  };
  const g = graphOf([settingsNode(), own])['@graph'];
  assert.equal(g.length, 1, 'one Organization');
  assert.deepEqual(g[0].contactPoint, own.contactPoint, 'the site’s list is used whole, not mixed with the generated one');
  assert.equal(g[0].telephone, '+1 555 010 0100', 'what only Markstage wrote stays');
  assert.equal(g[0].name, 'Example Co');
  assert.deepEqual(g[0].sameAs, ['https://x.com/exampleco', 'https://www.linkedin.com/company/example'], 'lists of plain values are joined');
  assert.deepEqual(g[0].knowsAbout, ['Astro', 'SEO']);
});

test('merge: objects are merged deeply, the later value wins where both say something, and the first node keeps its place', () => {
  const first = { '@id': 'a', '@type': 'Organization', address: { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressCountry: 'CA' }, name: 'Settings name', logo: { '@type': 'ImageObject', url: 'https://x/logo.png' } };
  const other = { '@id': 'b', '@type': 'WebSite' };
  const mine = { '@id': 'a', '@type': ['Organization', 'LocalBusiness'], address: { '@type': 'PostalAddress', addressLocality: 'Toronto', postalCode: 'M5V' }, name: 'My name', logo: { '@type': 'ImageObject', width: 100 } };
  const g = graphOf([first, other, mine])['@graph'];
  assert.deepEqual(g.map((n) => n['@id']), ['a', 'b']);
  assert.equal(g[0].name, 'My name');
  assert.deepEqual(g[0].address, { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressCountry: 'CA', addressLocality: 'Toronto', postalCode: 'M5V' }, 'the street the settings gave stays');
  assert.deepEqual(g[0].logo, { '@type': 'ImageObject', url: 'https://x/logo.png', width: 100 });
  assert.deepEqual(g[0]['@type'], ['Organization', 'LocalBusiness'], 'the types are joined');
  assert.deepEqual(first.address, { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressCountry: 'CA' }, 'the nodes that came in are not changed');
  assert.deepEqual(graphOf([{ '@id': 'c', x: 1 }, { '@id': 'c', x: undefined, y: 2 }])['@graph'], [{ '@id': 'c', x: 1, y: 2 }]);
  assert.equal(graphOf([{ name: 'no id' }, { name: 'no id' }])['@graph'].length, 2, 'nodes with no @id are never merged');
});

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-seo-org-')));
before(() => {
  fs.mkdirSync(path.join(root, 'src/site'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/site/head.json'), JSON.stringify({ organization: { name: 'Example Co', email: 'hello@example.com', phone: '+1 555 010 0100' } }));
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a page whose jsonLd holds the site’s own Organization keeps its contact points in the built head', () => {
  const cfg = normalizeConfig({ siteName: 'Example', siteUrl: SITE, head: { file: 'src/site/head.json' }, collections: [] }, root);
  const own = { '@context': 'https://schema.org', '@type': 'Organization', '@id': ID, contactPoint: [{ '@type': 'ContactPoint', contactType: 'sales', telephone: '+1 555 010 0199' }, { '@type': 'ContactPoint', contactType: 'support', email: 'help@example.com' }] };
  const m = headFor(cfg, { path: '/', title: 'Home', jsonLd: [own] });
  const orgs = m.graph['@graph'].filter((n) => n['@type'] === 'Organization');
  assert.equal(orgs.length, 1);
  assert.deepEqual(orgs[0].contactPoint.map((c) => c.contactType), ['sales', 'support']);
  assert.equal(orgs[0].telephone, '+1 555 010 0100');
});
