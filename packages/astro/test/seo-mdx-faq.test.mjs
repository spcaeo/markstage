// An FAQPage from the FAQ components of an MDX entry (src/seo/mdx-faq.mjs): the collection's `faq` names them, <Head>'s
// model reads their items from the entry's MDX (its body, or its file) and writes one FAQPage.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { normalizeConfig } from '../src/config.mjs';
import { headFor } from '../src/seo/index.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-mdxfaq-')));
const SITE = 'https://www.example.com';
let cfg;

const ARTICLE = `---
title: Pricing
---

import Faq from '../../components/Faq.astro';

# Pricing

<Faq items={[
  { q: 'Is it free?', a: 'Yes, **for now**. See [the plan](/plans/).' },
  { q: 'Can I export?', a: '<p>Any time, as CSV &amp; JSON.</p>' },
]} />

More text.

<Faq items={[{ q: 'Hidden?', a: 'No.' }]} structuredData={false} />
<Faq items={[{ q: 'Second block?', a: 'It joins the first.' }]} />
`;

before(() => {
  fs.mkdirSync(path.join(root, 'src/content/guides'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/content/guides/pricing.mdx'), ARTICLE);
  fs.writeFileSync(path.join(root, 'src/content/guides/plain.mdx'), '---\ntitle: Plain\n---\n\nNo FAQ here.\n');
  fs.writeFileSync(path.join(root, 'src/content/guides/broken.mdx'), '---\ntitle: Broken\n---\n\n<Faq items={[{ q: \n');
  cfg = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      head: {},
      collections: [
        { id: 'guides', format: 'mdx', dir: 'src/content/guides', url: '/guides/{id}/', faq: { component: 'Faq', items: 'items', question: 'q', answer: 'a' } },
        { id: 'notes', format: 'mdx', dir: 'src/content/notes', url: '/notes/{id}/' },
      ],
    },
    root,
  );
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const faqs = (m) => m.graph['@graph'].filter((n) => n['@type'] === 'FAQPage');
const entry = (id, extra = {}) => ({ id, data: { title: id }, ...extra });

test('the FAQ components of the MDX file make one FAQPage, with plain text answers; a component that opts out is left out', () => {
  const [faq, ...more] = faqs(headFor(cfg, { collection: 'guides', entry: entry('pricing') }));
  assert.equal(more.length, 0, 'one FAQPage for the whole page');
  assert.equal(faq['@id'], `${SITE}/guides/pricing/#faq`);
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), [
    ['Is it free?', 'Yes, for now. See the plan.'],
    ['Can I export?', 'Any time, as CSV & JSON.'],
    ['Second block?', 'It joins the first.'],
  ]);
});

test('the entry’s own body is used when it has one (Astro gives it), else the file is read', () => {
  const body = "<Faq items={[{ q: 'From the body?', a: 'Yes.' }]} />";
  const m = headFor(cfg, { collection: 'guides', entry: entry('pricing', { body }) });
  assert.deepEqual(faqs(m)[0].mainEntity.map((q) => q.name), ['From the body?']);
  const withFront = headFor(cfg, { collection: 'guides', entry: entry('nothing-on-disk', { body: `---\ntitle: x\n---\n\n${body}` }) });
  assert.equal(faqs(withFront).length, 1, 'a body that still has its front matter is read too');
});

test('no FAQ in the page, no file, a broken file or a collection with no `faq` makes no FAQPage', () => {
  assert.equal(faqs(headFor(cfg, { collection: 'guides', entry: entry('plain') })).length, 0);
  assert.equal(faqs(headFor(cfg, { collection: 'guides', entry: entry('missing') })).length, 0);
  assert.equal(faqs(headFor(cfg, { collection: 'guides', entry: entry('broken') })).length, 0);
  assert.equal(faqs(headFor(cfg, { collection: 'notes', entry: entry('pricing', { body: "<Faq items={[{ q: 'Q?', a: 'A.' }]} />" }) })).length, 0, 'the collection did not name the component');
  assert.equal(faqs(headFor(cfg, { collection: 'guides', entry: entry('../../../etc/passwd') })).length, 0, 'an id never reaches outside the collection');
});

test('the site’s own structuredData key is the one a component opts out with', () => {
  const body = "<Faq items={[{ q: 'A?', a: 'a' }]} noSchema={false} />\n<Faq items={[{ q: 'B?', a: 'b' }]} structuredData={false} />";
  const names = (m) => faqs(m).flatMap((n) => n.mainEntity.map((q) => q.name));
  assert.deepEqual(names(headFor(cfg, { collection: 'guides', entry: entry('x', { body }) })), ['A?']);
  assert.deepEqual(names(headFor(cfg, { collection: 'guides', entry: entry('x', { body }), structuredDataKey: 'noSchema' })), ['B?']);
  const renamed = { ...cfg, head: { ...cfg.head, structuredDataKey: 'noSchema' } };
  assert.deepEqual(names(headFor(renamed, { collection: 'guides', entry: entry('x', { body }) })), ['B?']);
});
