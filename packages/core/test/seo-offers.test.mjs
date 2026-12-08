// Service, Offer and OfferCatalog builders (src/seo-offers.mjs) and a collection's `schema` mapping of type Service.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateOfferNode, audienceNode, channelNode, offerCatalogNode, offerNode, offersOf, serviceNode } from '../src/seo-offers.mjs';
import { resolveSchema, schemaConfigOf } from '../src/seo-schema.mjs';

const abs = (s) => (s.startsWith('/') ? `https://www.example.com${s}` : s);

test('an offer: a price and currency, what it is for, an availability; a bad price or currency is left out', () => {
  assert.deepEqual(offerNode({ name: 'Audit', price: 49, priceCurrency: 'usd', url: '/audit/', availability: 'InStock', itemOffered: { type: 'Service', name: 'SEO audit' } }, { absolute: abs }), {
    '@type': 'Offer',
    name: 'Audit',
    url: 'https://www.example.com/audit/',
    price: '49',
    priceCurrency: 'USD',
    availability: 'https://schema.org/InStock',
    itemOffered: { '@type': 'Service', name: 'SEO audit' },
  });
  assert.equal(offerNode({ price: '$1,200.50', priceCurrency: 'CAD' }).price, '1200.50');
  const odd = offerNode({ name: 'x', price: 'from ten', priceCurrency: 'dollars', availability: 'whenever' });
  assert.deepEqual(odd, { '@type': 'Offer', name: 'x' }, 'no price, no currency without a price, no availability');
  assert.equal(offerNode({ priceCurrency: 'USD' }), null, 'nothing to say');
  assert.equal(offerNode('nope'), null);
  const mine = { '@type': 'Offer', price: '5' };
  assert.equal(offerNode(mine), mine, 'a node is passed through');
});

test('offers: one stays an object, several are a list, nothing says null', () => {
  assert.deepEqual(offersOf({ name: 'A' }), { '@type': 'Offer', name: 'A' });
  assert.equal(offersOf([{ name: 'A' }, { name: 'B' }, {}]).length, 2);
  assert.equal(offersOf(undefined), null);
});

test('an offer catalog wraps each item in an offer for the service it names', () => {
  const c = offerCatalogNode({ name: 'Services', items: [{ name: 'Audit', description: 'A look.', url: '/audit/', price: 99, priceCurrency: 'USD' }, { name: 'Gadget', type: 'Product' }, 'Plain', { description: 'no name' }] }, { absolute: abs });
  assert.equal(c['@type'], 'OfferCatalog');
  assert.equal(c.name, 'Services');
  assert.deepEqual(c.itemListElement, [
    { '@type': 'Offer', price: '99', priceCurrency: 'USD', itemOffered: { '@type': 'Service', name: 'Audit', description: 'A look.', url: 'https://www.example.com/audit/' } },
    { '@type': 'Offer', itemOffered: { '@type': 'Product', name: 'Gadget' } },
    { '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'Plain' } },
  ]);
  assert.equal(offerCatalogNode({ name: 'Empty', items: [] }), null);
});

test('a service: provider, area, type, offers and a catalog', () => {
  const s = serviceNode(
    { id: 'https://www.example.com/seo/#service', name: 'SEO', serviceType: 'Search engine optimisation', provider: 'https://www.example.com/#organization', areaServed: ['CA', 'US'], image: '/seo.png', offers: [{ name: 'Basic', price: 500, priceCurrency: 'CAD' }], hasOfferCatalog: { name: 'Plans', items: [{ name: 'Basic' }] } },
    { absolute: abs },
  );
  assert.equal(s['@type'], 'Service');
  assert.deepEqual(s.provider, { '@id': 'https://www.example.com/#organization' });
  assert.deepEqual(s.areaServed, ['CA', 'US']);
  assert.deepEqual(s.image, { '@type': 'ImageObject', url: 'https://www.example.com/seo.png' });
  assert.deepEqual(s.offers, { '@type': 'Offer', name: 'Basic', price: '500', priceCurrency: 'CAD' });
  assert.equal(s.hasOfferCatalog['@type'], 'OfferCatalog');
  assert.deepEqual(serviceNode({ name: 'X', provider: 'Example Co', areaServed: 'Toronto' }), { '@type': 'Service', name: 'X', provider: { '@type': 'Organization', name: 'Example Co' }, areaServed: 'Toronto' });
  assert.equal(serviceNode({ description: 'no name' }), null);
});

const fail = (m) => {
  throw new Error(m);
};

test('a collection’s schema of type Service: the provider is the Organization, offers and the area come from fields', () => {
  const schema = schemaConfigOf({ id: 'services', schema: { type: 'Service', serviceType: 'kind', areaServed: 'areas', offers: 'plans', hasOfferCatalog: { value: { name: 'Plans', items: [{ name: 'Basic' }] } } } }, fail);
  const data = { title: 'SEO', kind: 'SEO', areas: ['CA', 'US'], plans: [{ name: 'Basic', price: '500', priceCurrency: 'CAD' }, { name: 'Pro', price: 900, priceCurrency: 'CAD' }] };
  const n = resolveSchema(schema, { data, url: 'https://www.example.com/seo/', page: { title: 'SEO services', description: 'We do SEO.', image: 'https://www.example.com/seo.png' }, absolute: abs, orgId: 'https://www.example.com/#organization' });
  assert.equal(n['@type'], 'Service');
  assert.equal(n['@id'], 'https://www.example.com/seo/#service');
  assert.equal(n.name, 'SEO services', 'the page’s own title');
  assert.equal(n.description, 'We do SEO.');
  assert.equal(n.url, 'https://www.example.com/seo/');
  assert.equal(n.serviceType, 'SEO');
  assert.deepEqual(n.areaServed, ['CA', 'US']);
  assert.deepEqual(n.provider, { '@id': 'https://www.example.com/#organization' });
  assert.deepEqual(n.offers.map((o) => [o.name, o.price, o.priceCurrency]), [['Basic', '500', 'CAD'], ['Pro', '900', 'CAD']]);
  assert.equal(n.hasOfferCatalog.itemListElement.length, 1);
});

test('a mapped provider and name win over the defaults', () => {
  const schema = schemaConfigOf({ id: 's', schema: { type: 'Service', name: 'heading', provider: { value: 'Partner Co' } } }, fail);
  const n = resolveSchema(schema, { data: { heading: 'Own name' }, url: 'https://www.example.com/s/', page: { title: 'T' }, orgId: 'https://www.example.com/#organization' });
  assert.equal(n.name, 'Own name');
  assert.deepEqual(n.provider, { '@type': 'Organization', name: 'Partner Co' });
});

test('serviceNode: another name, who it is for, a price range and how it is reached', () => {
  const abs = (p) => (p.startsWith('/') ? `https://www.example.com${p}` : p);
  const n = serviceNode(
    {
      name: 'Website audit',
      alternateName: ['Site audit', 'Website audit', 'SEO audit'],
      audience: ['Small businesses', { audienceType: 'Shops', type: 'BusinessAudience' }],
      offers: { lowPrice: '$499', highPrice: 2500, priceCurrency: 'cad', offerCount: 3 },
      availableChannel: { name: 'Book online', url: '/book/', phone: '+1 555 010 0100', availableLanguage: ['English', 'French'] },
    },
    { absolute: abs },
  );
  assert.deepEqual(n.alternateName, ['Site audit', 'SEO audit'], 'the name itself is not repeated');
  assert.deepEqual(n.audience, [{ '@type': 'Audience', audienceType: 'Small businesses' }, { '@type': 'BusinessAudience', audienceType: 'Shops' }]);
  assert.deepEqual(n.offers, { '@type': 'AggregateOffer', lowPrice: '499', highPrice: '2500', priceCurrency: 'CAD', offerCount: 3 });
  assert.deepEqual(n.availableChannel, {
    '@type': 'ServiceChannel',
    name: 'Book online',
    serviceUrl: 'https://www.example.com/book/',
    servicePhone: { '@type': 'ContactPoint', telephone: '+1 555 010 0100' },
    availableLanguage: ['English', 'French'],
  });
  assert.equal(serviceNode({ name: 'X', alternateName: 'Y', audience: 'Teams' }).alternateName, 'Y', 'one stays one');
});

test('serviceNode: an audience given as a ready node (with @type) is passed through as it is; the text form is unchanged', () => {
  const ready = { '@type': 'BusinessAudience', name: 'Small firms', numberOfEmployees: { '@type': 'QuantitativeValue', maxValue: 50 } };
  const copy = structuredClone(ready);
  assert.deepEqual(serviceNode({ name: 'Audit', audience: ready }).audience, copy, 'name stays name: no audienceType is written');
  assert.deepEqual(ready, copy, 'the node given is not changed');
  assert.deepEqual(serviceNode({ name: 'Audit', audience: [ready, 'Teams'] }).audience, [copy, { '@type': 'Audience', audienceType: 'Teams' }]);
  assert.deepEqual(serviceNode({ name: 'Audit', audience: { '@id': 'https://www.example.com/#smb' } }).audience, { '@id': 'https://www.example.com/#smb' }, 'a reference by @id too');
  assert.deepEqual(serviceNode({ name: 'Audit', audience: 'Teams' }).audience, { '@type': 'Audience', audienceType: 'Teams' });
  assert.deepEqual(audienceNode({ type: 'BusinessAudience', audienceType: 'Shops' }), { '@type': 'BusinessAudience', audienceType: 'Shops' });
});

test('a price range: a high price under the low one, a count that is not a whole number and a bare currency are left out', () => {
  assert.deepEqual(aggregateOfferNode({ lowPrice: 500, highPrice: 100, priceCurrency: 'USD', offerCount: 2.5 }), { '@type': 'AggregateOffer', lowPrice: '500', priceCurrency: 'USD' });
  assert.equal(aggregateOfferNode({ priceCurrency: 'USD' }), null);
  assert.deepEqual(offerNode({ offerCount: 4 }), { '@type': 'AggregateOffer', offerCount: 4 });
  assert.equal(channelNode({}), undefined, 'a channel that says nothing is left out');
  assert.equal(audienceNode(['', null]), undefined);
});
