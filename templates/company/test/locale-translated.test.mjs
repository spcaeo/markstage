// A translated language: a copy with no `everyPage`, only the pages somebody translated, joined to the original by a
// group in src/site/translations.json. Built on a fixture site with a French copy (no demo pages ship in a second
// language); each page of a group lists all of its copies, and a French page nobody joined lists none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readPage } from '../src/lib/seo/scan.mjs';
import { LOCALES } from '../src/site/site.mjs';
import { buildFixture, root } from './seo-support/fixture.mjs';

let site;
before(() => {
  const siteFile = fs.readFileSync(path.join(root, 'src/site/site.mjs'), 'utf8');
  const withFrench = siteFile.replace(/(\n\];\n)/, "  { code: 'fr', prefix: '/fr', label: 'Français', variety: 'French', ogLocale: 'fr_FR', words: 'en' },\n];\n");
  assert.notEqual(withFrench, siteFile, 'the French copy was added to site.mjs');
  const page = (uri, title) => JSON.stringify({ uri, title, seo: { description: `${title}: a page made for a test.` }, sections: [] });
  // a translated language has its own route folder, so Astro does not copy its pages under the other copies' prefixes
  const frenchRoute = `---
import { getCollection } from 'astro:content';
import PageLayout from '../../layouts/PageLayout.astro';
import { slugParam } from '../../lib/paths';
export async function getStaticPaths() {
  const pages = (await getCollection('pages')).filter((p) => p.data.uri.startsWith('/fr/'));
  return pages.map((entry) => ({ params: { slug: slugParam(entry.data.uri.slice('/fr'.length)) }, props: { entry } }));
}
---
<PageLayout page={Astro.props.entry} />
`;
  site = buildFixture({
    'src/pages/fr/[...slug].astro': frenchRoute,
    'src/site/site.mjs': withFrench,
    'src/site/translations.json': JSON.stringify({ groups: [{ 'en-US': '/about/', fr: '/fr/a-propos/' }] }),
    'src/content/pages/about.json': page('/about/', 'About us'),
    'src/content/pages/a-propos.json': page('/fr/a-propos/', 'À propos'),
    'src/content/pages/seulement.json': page('/fr/seulement/', 'Seulement en français'),
  });
});
after(() => site?.cleanup());
const at = (p) => readPage(`${p}/index.html`, site.read(`${p}/index.html`));

test('the original, its regional copies and its French translation list one another, with x-default at the original', () => {
  // the site's own copies (one or more), then the French one the fixture adds, then x-default at the original
  const regional = LOCALES.filter((l) => l.everyPage).map((l) => ({ hreflang: l.code, href: `https://www.example.com${l.prefix}/about/` }));
  const want = [...regional, { hreflang: 'fr', href: 'https://www.example.com/fr/a-propos/' }, { hreflang: 'x-default', href: 'https://www.example.com/about/' }];
  for (const p of [...LOCALES.filter((l) => l.everyPage).map((l) => `${l.prefix}/about`.replace(/^\//, '')), 'fr/a-propos']) assert.deepEqual(at(p).hreflang, want, p);
});

test('the French page is its own canonical, in French, and a French page in no group has no hreflang', () => {
  assert.equal(at('fr/a-propos').canonical, 'https://www.example.com/fr/a-propos/');
  assert.equal(at('fr/a-propos').lang, 'fr');
  assert.deepEqual(at('fr/seulement').hreflang, []);
});

test('a copy without every page has no page the translators did not write', () => {
  assert.ok(!site.exists('fr/about/index.html'));
  assert.ok(!site.exists('fr/index.html'));
});

test('the sitemap index names the French sitemap, which lists its two pages; the group page carries every alternate', () => {
  assert.match(site.read('sitemap.xml'), /sitemap-fr\.xml/);
  const fr = site.read('sitemap-fr.xml');
  assert.match(fr, /<loc>https:\/\/www\.example\.com\/fr\/a-propos\/<\/loc>/);
  assert.match(fr, /<loc>https:\/\/www\.example\.com\/fr\/seulement\/<\/loc>/);
  const entry = fr.match(/<url><loc>https:\/\/www\.example\.com\/fr\/a-propos\/<\/loc>.*?<\/url>/)[0];
  assert.equal((entry.match(/<xhtml:link /g) ?? []).length, LOCALES.filter((l) => l.everyPage).length + 2, 'one alternate per regional copy, the French page and x-default');
});

test('the trail of a French page starts at the French home, or the site home when the French copy has none', () => {
  const [list] = JSON.parse(at('fr/a-propos').jsonLd[0])['@graph'].filter((n) => n['@type'] === 'BreadcrumbList');
  assert.deepEqual(list.itemListElement.map((i) => i.item), ['https://www.example.com/', 'https://www.example.com/fr/a-propos/']);
});
