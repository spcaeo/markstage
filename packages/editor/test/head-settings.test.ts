// The head kit's screens (src/site-settings/head/): an ID is checked as typed with the pattern the server sends (the one
// the build uses), the server's refusals are found by the path of the setting, and ⌘K finds the two parts only on a
// site that uses the head settings and only for a manager.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { trackerOk, issuesOf, isStale } = await import('../src/site-settings/head/check.ts');
const { screenIndex, searchScreens } = await import('../src/palette-screens.ts');
const { TRACKERS } = await import('@markstage/core/head');

// as the server sends them: the pattern as the source of a regular expression
const trackers = Object.entries(TRACKERS).map(([id, t]: [string, any]) => ({ id, label: t.label, hint: t.hint, example: t.example, pattern: t.pattern.source }));
const by = Object.fromEntries(trackers.map((t) => [t.id, t]));

test('an ID is fine when empty or of the tool’s shape, and refused otherwise, as typed', () => {
  assert.equal(trackerOk(by.gtm, ''), true, 'empty: the tool is off');
  assert.equal(trackerOk(by.gtm, '  '), true);
  assert.equal(trackerOk(by.gtm, 'GTM-ABC1234'), true);
  assert.equal(trackerOk(by.gtm, ' GTM-ABC1234 '), true, 'spaces around it do not count');
  assert.equal(trackerOk(by.gtm, 'gtm-abc1234'), false);
  assert.equal(trackerOk(by.gtm, 'UA-12345-1'), false);
  assert.equal(trackerOk(by.ga4, 'G-ABC123DEF4'), true);
  assert.equal(trackerOk(by.ga4, 'GTM-ABC1234'), false, 'the wrong tool’s ID');
  assert.equal(trackerOk(by.plausible, 'example.com'), true);
  assert.equal(trackerOk(by.plausible, 'https://example.com'), false, 'a domain, not an address');
  assert.equal(trackerOk(by.skald, 'www.example.com'), true);
  assert.equal(trackerOk(by.ahrefs, 'a1B2c3D4e5F6g7H8i9J0kL'), true);
  assert.equal(trackerOk(by.ahrefs, '<script>'), false);
});

test('the server’s refusal gives its messages by the path of the setting; a stale version is told apart', () => {
  // what the editor's ApiError carries: the status and the whole answer
  const refusal = Object.assign(new Error('Fix it'), { status: 422, data: { issues: [{ path: 'feeds.1.path', message: 'A feed’s address ends in .xml.' }, { path: 'tracking.gtm', message: 'Not an ID.' }] } });
  assert.deepEqual([...issuesOf(refusal)], [['feeds.1.path', 'A feed’s address ends in .xml.'], ['tracking.gtm', 'Not an ID.']]);
  assert.deepEqual([...issuesOf(new Error('x'))], []);
  assert.equal(isStale(Object.assign(new Error('Reload'), { status: 409 })), true);
  assert.equal(isStale(refusal), false);
});

test('⌘K finds the Social part of Search & AI by its plain words', () => {
  const on = screenIndex('administrator', [], { head: true });
  assert.deepEqual(searchScreens('share picture', 'administrator', on).map((s) => s.href), ['#/settings/search-ai']);
  assert.deepEqual(searchScreens('favicon', 'administrator', on).map((s) => s.href), ['#/settings/search-ai']);
});

test('the Social draft writes only what is set, and nothing at all when it is empty', async () => {
  const { socialRaw } = await import('../src/site-settings/head/social-draft.ts');
  const empty = { siteName: '', locale: '', twitterCard: 'summary_large_image', twitterSite: '', image: '', imageAlt: '', favicon: '', appleTouchIcon: '' };
  assert.equal(socialRaw(empty), null);
  assert.deepEqual(socialRaw({ ...empty, siteName: ' Example Co ', twitterCard: 'summary', favicon: '/favicon.svg' }), { siteName: 'Example Co', twitterCard: 'summary', icons: { favicon: '/favicon.svg' } });
  assert.deepEqual(socialRaw({ ...empty, image: '/share.png', imageAlt: ' The logo on lime ' }), { image: '/share.png', imageAlt: 'The logo on lime' });
  assert.deepEqual(socialRaw({ ...empty, twitterSite: 'exampleco' }), { twitterSite: '@exampleco' }, 'the handle gets its @');
  assert.deepEqual(socialRaw({ ...empty, twitterSite: '@exampleco' }), { twitterSite: '@exampleco' });
  assert.deepEqual(socialRaw({ ...empty, iconUrls: 'relative' }), { iconUrls: 'relative' }, 'iconUrls set in the file survives a save');
  assert.equal(socialRaw({ ...empty, iconUrls: 'absolute' }), null, 'the default is not written');
});

test('the Organization draft writes only what is set; the year is a number, the lists are one per line', async () => {
  const { orgRaw, blankContact } = await import('../src/site-settings/head/org-draft.ts');
  const empty = { name: '', legalName: '', logo: '', image: '', description: '', slogan: '', email: '', phone: '', address: '', addressLocality: '', addressRegion: '', postalCode: '', addressTelephone: '', country: '', foundingYear: '', numberOfEmployees: '', founder: '', areaServed: '', sameAs: '', contactPoint: [], location: [], catalogName: '', catalogItems: [] };
  assert.equal(orgRaw(empty), null);
  assert.deepEqual(orgRaw({ ...empty, name: ' Example Co ', foundingYear: '2019', sameAs: 'https://x.com/exampleco\n\n  https://www.linkedin.com/company/example ' }), { name: 'Example Co', foundingYear: 2019, sameAs: ['https://x.com/exampleco', 'https://www.linkedin.com/company/example'] });
  assert.deepEqual(orgRaw({ ...empty, foundingYear: '19' }), { foundingYear: '19' }, 'a wrong year is sent as typed, so the server names it');
  assert.deepEqual(orgRaw({ ...empty, numberOfEmployees: '25', founder: 'Sam\nKim', areaServed: 'CA\nUS', slogan: 'Ship it.', image: '/team.jpg' }), { numberOfEmployees: 25, founder: ['Sam', 'Kim'], areaServed: ['CA', 'US'], slogan: 'Ship it.', image: '/team.jpg' });
  assert.deepEqual(orgRaw({ ...empty, numberOfEmployees: '11-50' }), { numberOfEmployees: '11-50' });
  // the street alone stays plain text, as before; with a city, region or postal code it is the parts of an address
  assert.deepEqual(orgRaw({ ...empty, address: '1 Main Street', country: 'CA' }), { address: '1 Main Street', country: 'CA' });
  assert.deepEqual(orgRaw({ ...empty, address: '1 Main Street', addressLocality: 'Toronto', postalCode: 'M5V 2T6', country: 'CA' }), { address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', postalCode: 'M5V 2T6' }, country: 'CA' });
  assert.deepEqual(orgRaw({ ...empty, addressLocality: 'Toronto' }), { address: { addressLocality: 'Toronto' } });
  // the phone at the address goes inside it (PostalAddress telephone)
  assert.deepEqual(orgRaw({ ...empty, address: '1 Main Street', addressTelephone: ' +1 555 010 0177 ' }), { address: { streetAddress: '1 Main Street', telephone: '+1 555 010 0177' } });
  assert.deepEqual(orgRaw({ ...empty, contactPoint: [{ ...blankContact(), contactType: 'sales', url: ' /contact/ ' }] }), { contactPoint: [{ contactType: 'sales', url: '/contact/' }] });
  // contact points: commas make lists; an empty row is dropped; a half-filled one goes to the server to be named
  const contactPoint = [{ ...blankContact(), contactType: 'sales', email: ' sales@example.com ', areaServed: 'CA, US ,', availableLanguage: 'English, French' }, blankContact(), { ...blankContact(), telephone: '+1 555 010 0100' }];
  assert.deepEqual(orgRaw({ ...empty, contactPoint }), { contactPoint: [{ contactType: 'sales', email: 'sales@example.com', areaServed: ['CA', 'US'], availableLanguage: ['English', 'French'] }, { telephone: '+1 555 010 0100' }] });
  // offices: the address parts go under address
  const location = [{ name: 'Toronto office', streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: '', postalCode: '', addressCountry: 'CA', telephone: '' }, { name: '', streetAddress: '', addressLocality: '', addressRegion: '', postalCode: '', addressCountry: '', telephone: '' }];
  assert.deepEqual(orgRaw({ ...empty, location }), { location: [{ name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' } }] });
  // the catalog: its name and the items that have anything in them
  const catalogItems = [{ name: 'SEO audit', description: '', url: '/services/seo-audit/', type: '', price: '499', priceCurrency: 'CAD' }, { name: '', description: '', url: '', type: '', price: '', priceCurrency: '' }, { name: 'Widget', description: '', url: '', type: 'Product', price: '', priceCurrency: '' }];
  assert.deepEqual(orgRaw({ ...empty, catalogName: 'Our services', catalogItems }), { hasOfferCatalog: { name: 'Our services', items: [{ name: 'SEO audit', url: '/services/seo-audit/', price: '499', priceCurrency: 'CAD' }, { name: 'Widget', type: 'Product' }] } });
});

test('the Organization draft reads what the server sends, so a save with no change writes the same file', async () => {
  const { orgDraftOf, orgRaw } = await import('../src/site-settings/head/org-draft.ts');
  const organization = {
    name: 'Example Co', legalName: '', logo: '/logo.png', image: '/team.jpg', description: '', slogan: 'Ship it.', email: 'hello@example.com', phone: '', country: 'CA', foundingYear: 2019, numberOfEmployees: '11-50',
    address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5V 2T6' },
    founder: ['Sam Example'], areaServed: ['CA', 'US'], sameAs: ['https://x.com/exampleco'],
    contactPoint: [{ contactType: 'sales', telephone: '+1 555 010 0101', areaServed: ['CA'], availableLanguage: ['English', 'French'] }],
    location: [{ name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' }],
    hasOfferCatalog: { name: 'Our services', items: [{ name: 'SEO audit', price: '499', priceCurrency: 'CAD' }] },
  };
  const d = orgDraftOf({ head: { organization } } as never);
  assert.equal(d.address, '1 Main Street');
  assert.equal(d.addressLocality, 'Toronto');
  assert.equal(d.contactPoint[0].areaServed, 'CA');
  assert.equal(d.contactPoint[0].availableLanguage, 'English, French');
  assert.deepEqual(orgRaw(d), {
    name: 'Example Co', logo: '/logo.png', image: '/team.jpg', slogan: 'Ship it.', email: 'hello@example.com', country: 'CA', foundingYear: 2019, numberOfEmployees: '11-50',
    address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5V 2T6' },
    founder: ['Sam Example'], areaServed: ['CA', 'US'], sameAs: ['https://x.com/exampleco'],
    contactPoint: [{ contactType: 'sales', telephone: '+1 555 010 0101', areaServed: ['CA'], availableLanguage: ['English', 'French'] }],
    location: [{ name: 'Toronto office', address: { streetAddress: '1 Main Street', addressLocality: 'Toronto', addressCountry: 'CA' }, telephone: '+1 555 010 0100' }],
    hasOfferCatalog: { name: 'Our services', items: [{ name: 'SEO audit', price: '499', priceCurrency: 'CAD' }] },
  });
  // an address with its country inside moves the country to the country field
  const inside = orgDraftOf({ head: { organization: { ...organization, country: '', address: { streetAddress: '1 Main Street', addressCountry: 'CA' } } } } as never);
  assert.equal(inside.country, 'CA');
  // the old files: a plain street, no new keys
  const old = orgDraftOf({ head: { organization: { name: 'X', legalName: '', logo: '', description: '', email: '', phone: '', address: '1 Main Street', country: '', foundingYear: null, sameAs: [] } } } as never);
  assert.deepEqual(orgRaw(old), { name: 'X', address: '1 Main Street' });
});

test('the Sitemap and robots draft: pictures only while the sitemap is on; the lists are kept while robots is off', async () => {
  const { sitemapRaw, robotsRaw } = await import('../src/site-settings/head/crawl-draft.ts');
  const off = { sitemap: false, images: true, robots: false, blockAi: [], disallow: '' };
  assert.equal(sitemapRaw(off), null);
  assert.equal(robotsRaw(off), null);
  assert.deepEqual(sitemapRaw({ ...off, sitemap: true }), { enabled: true, images: true });
  assert.deepEqual(sitemapRaw({ ...off, sitemap: true, images: false }), { enabled: true });
  assert.deepEqual(robotsRaw({ ...off, robots: true }), { enabled: true });
  assert.deepEqual(robotsRaw({ ...off, blockAi: ['gptbot'], disallow: ' /private/\n\n/search ' }), { enabled: false, blockAi: ['gptbot'], disallow: ['/private/', '/search'] });
});

test('⌘K finds Search & AI and Tracking by their plain words, for a manager on a site that uses them', () => {
  const on = screenIndex('administrator', [], { head: true });
  assert.deepEqual(searchScreens('llms', 'administrator', on).map((s) => s.href), ['#/settings/search-ai']);
  assert.deepEqual(searchScreens('rss feed', 'administrator', on).map((s) => s.href), ['#/settings/search-ai']);
  assert.deepEqual(searchScreens('analytics', 'administrator', on).map((s) => s.href), ['#/settings/tracking']);
  assert.deepEqual(searchScreens('tag manager', 'owner', screenIndex('owner', [], { head: true })).map((s) => s.href), ['#/settings/tracking']);
  assert.equal(on.some((s) => s.href === '#/settings/search-ai'), true);
  assert.equal(screenIndex('administrator', []).some((s) => s.href.includes('search-ai') || s.href.includes('tracking')), false, 'a site without head has neither');
  assert.equal(screenIndex('editor', [], { head: true }).some((s) => s.href.includes('search-ai') || s.href.includes('tracking')), false, 'an editor does not');
});

test('the Footer draft writes a part only when it is off or its words are not the defaults, and each locale’s own words', async () => {
  const { footerDraftOf, footerRaw } = await import('../src/site-settings/head/footer-draft.ts');
  const { FOOTER_DEFAULTS, FOOTER_FIELDS } = await import('@markstage/core/head');
  const defaults = FOOTER_DEFAULTS as never;
  const meta = { fields: FOOTER_FIELDS, defaults, locales: [{ code: 'en', label: 'English', default: true }, { code: 'fr', label: 'Français', default: false }] };
  const fresh = footerDraftOf({ head: { footer: structuredClone(FOOTER_DEFAULTS) }, footer: meta } as never);
  assert.equal(fresh.parts.builtWith!.enabled, true);
  assert.equal(fresh.parts.builtWith!.words.text, 'Built with Markstage', 'the field shows the words in use');
  assert.deepEqual(Object.keys(fresh.translations), ['fr'], 'the main locale has no translation of its own');
  assert.equal(footerRaw(fresh, defaults), null, 'nothing changed: nothing written');
  fresh.parts.builtWith!.enabled = false;
  assert.deepEqual(footerRaw(fresh, defaults), { builtWith: { enabled: false } });
  fresh.parts.builtWith!.enabled = true;
  fresh.parts.builtWith!.words.text = '  Made  with Markstage ';
  fresh.translations.fr!.builtWith!.text = ' Fait avec Markstage ';
  assert.deepEqual(footerRaw(fresh, defaults), { builtWith: { text: 'Made with Markstage' }, translations: { fr: { builtWith: { text: 'Fait avec Markstage' } } } });
  // what the file says comes back as it was: a save with no change writes the same file
  const saved = footerDraftOf({ head: { footer: { builtWith: { enabled: true, text: 'Made with Markstage' }, translations: { fr: { builtWith: { text: 'Fait avec Markstage' } } } } }, footer: meta } as never);
  assert.deepEqual(footerRaw(saved, defaults), { builtWith: { text: 'Made with Markstage' }, translations: { fr: { builtWith: { text: 'Fait avec Markstage' } } } });
  // Read as: off with its words kept; a translation of one word
  saved.parts.readAs!.enabled = false;
  saved.translations.fr!.readAs!.label = 'Lire en';
  assert.deepEqual(footerRaw(saved, defaults), { builtWith: { text: 'Made with Markstage' }, readAs: { enabled: false }, translations: { fr: { builtWith: { text: 'Fait avec Markstage' }, readAs: { label: 'Lire en' } } } });
});

test('the feeds draft: the automatic feed while nothing is set, false when off, left out while it is the automatic one', async () => {
  const { feedsDraftOf, feedsRaw, isAutoFeeds } = await import('../src/site-settings/head/feeds-draft.ts');
  const auto = [{ id: 'rss', title: 'Example Co', description: '', path: '/rss.xml', collections: ['posts'], limit: 50 }];
  const head = { feeds: [] } as never;
  const fresh = feedsDraftOf({ head, feedMode: 'auto', autoFeeds: auto });
  assert.deepEqual(fresh, { on: true, feeds: auto }, 'the automatic feed is shown as a row');
  assert.equal(isAutoFeeds(fresh, auto), true);
  assert.equal(feedsRaw(fresh, auto), undefined, 'unchanged: feeds stays out of the file');
  fresh.feeds[0]!.limit = 20;
  assert.deepEqual(feedsRaw(fresh, auto), [{ id: 'rss', title: 'Example Co', path: '/rss.xml', collections: ['posts'], limit: 20 }], 'changed: the list is the site’s own');
  assert.equal(isAutoFeeds(fresh, auto), false);
  fresh.feeds.splice(0, 1);
  assert.equal(feedsRaw(fresh, auto), false, 'the last feed removed: no feeds');
  assert.equal(feedsRaw({ on: false, feeds: auto }, auto), false, 'the switch off');
  assert.deepEqual(feedsDraftOf({ head, feedMode: 'off', autoFeeds: auto }), { on: false, feeds: [] });
  // a site with no dated collection: nothing is made, and an empty list stays out of the file
  assert.equal(feedsRaw(feedsDraftOf({ head, feedMode: 'auto', autoFeeds: [] }), []), undefined);
  const own = { feeds: [{ ...auto[0]!, id: 'blog', path: '/blog/rss.xml' }] } as never;
  assert.deepEqual(feedsDraftOf({ head: own, feedMode: 'own', autoFeeds: auto }).feeds.map((f) => f.path), ['/blog/rss.xml']);
});

test('⌘K finds the Footer part by its plain words, for a manager on a site that uses the head settings', () => {
  const on = screenIndex('administrator', [], { head: true });
  assert.deepEqual(searchScreens('built with', 'administrator', on).map((s) => s.href), ['#/settings/footer']);
  assert.deepEqual(searchScreens('credit', 'owner', screenIndex('owner', [], { head: true })).map((s) => s.href), ['#/settings/footer']);
  assert.deepEqual(searchScreens('read as', 'administrator', on).map((s) => s.href), ['#/settings/footer']);
  assert.equal(screenIndex('editor', [], { head: true }).some((s) => s.href === '#/settings/footer'), false, 'an editor does not');
});
