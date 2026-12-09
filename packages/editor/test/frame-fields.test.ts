// The fields the pages editor takes from a page's `page:ready` (src/pages/frame-fields.ts; security review 3 Nov,
// S2): the page's word is a hint; only fields the editor's own schema has inside a section, of a matching kind, are
// taken, and never code injection, status, SEO, author or a site's hidden fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameFieldOk, frameFields, topFieldOf } from '../src/pages/frame-fields.ts';
import { inferField } from '../src/pages/schema.ts';
import type { BoundField } from '../src/pages/types.ts';

const data = {
  title: 'About',
  uri: '/about/',
  seo: { title: 'About us' },
  codeInjection: { head: '', foot: '' },
  draft: false,
  author: 'ann',
  sections: [
    {
      discriminant: 'hero',
      value: {
        id: 'top',
        heading: 'We are here',
        headingLevel: 1,
        lead: '<p>Hi <b>there</b></p>',
        image: { src: '/a.png', alt: 'A' },
        buttons: [{ text: 'Go', href: '/go/' }],
        secret: 'x',
        seo: { title: 'nested' },
      },
    },
  ],
};
const root = inferField(data);
const none = () => false;
const ok = (path: string, kind: BoundField['kind'], hidden = none) => frameFieldOk({ path, kind }, root, data, hidden);

test('a section’s words, its picture, its button and its list are taken, as the site binds them', () => {
  assert.equal(ok('sections.0.value.heading', 'text'), true);
  assert.equal(ok('sections.0.value.lead', 'rich'), true);
  assert.equal(ok('sections.0.value.buttons.0.text', 'text'), true);
  assert.equal(ok('sections.0.value.image', 'image'), true);
  assert.equal(ok('sections.0.value.buttons.0', 'link'), true);
  assert.equal(ok('sections.0.value.buttons', 'list'), true);
});

test('page-level keys, code injection, status, SEO and author are never taken, whatever kind the page says', () => {
  for (const path of ['title', 'uri', 'seo.title', 'codeInjection', 'codeInjection.head', 'draft', 'author', 'sections.0.value.seo.title']) {
    for (const kind of ['text', 'rich', 'image', 'link', 'list'] as const) assert.equal(ok(path, kind), false, `${path} as ${kind}`);
  }
});

test('a field the schema does not have, or of another kind, or an address, is not taken', () => {
  assert.equal(ok('sections.0.value.nope', 'text'), false, 'not in the schema');
  assert.equal(ok('sections.1.value.heading', 'text'), false, 'no such section');
  assert.equal(ok('sections.0.value.headingLevel', 'text'), false, 'a number is not typed in place');
  assert.equal(ok('sections.0.value.image.src', 'text'), false, 'a picture’s file is set in the panel');
  assert.equal(ok('sections.0.value.buttons.0.href', 'text'), false, 'an address is set in the panel');
  assert.equal(ok('sections.0.discriminant', 'text'), false, 'the section’s kind');
  assert.equal(ok('sections.0.value.id', 'text'), false, 'the section’s anchor');
  assert.equal(ok('sections.0.value.heading', 'image'), false, 'a kind that does not match');
  assert.equal(ok('sections.0.value.__proto__', 'text'), false);
});

test('a site’s hidden fields are not taken; the list filter keeps only what passes', () => {
  assert.equal(ok('sections.0.value.secret', 'text', (p) => p.endsWith('.secret')), false);
  const kept = frameFields(
    [
      { path: 'sections.0.value.heading', kind: 'text' },
      { path: 'codeInjection.head', kind: 'text' },
      { path: 'seo.title', kind: 'text' },
    ],
    root,
    data,
    none,
  );
  assert.deepEqual(kept.map((f) => f.path), ['sections.0.value.heading']);
});

// ---- the site's settings as a page (config `settings`): the named parts of one entry replace "inside a section" ----------

const settingsData = {
  title: 'Site',
  header: { cta: { text: 'Book a call', href: '/contact/' }, logo: { src: '/logo.png', alt: 'Logo' }, note: 'Open 9 to 5' },
  footer: { text: 'Copyright', links: [{ text: 'Privacy', href: '/privacy/' }] },
  popups: { quote: { title: 'Get a quote' } },
  seo: { title: 'Site' },
  codeInjection: { head: '' },
  sections: [{ discriminant: 'hero', value: { heading: 'Not a part' } }],
};
const settingsRoot = inferField(settingsData);
const PARTS = ['header', 'footer', 'popups'];
const part = (path: string, kind: BoundField['kind'], hidden = none) => frameFieldOk({ path, kind }, settingsRoot, settingsData, hidden, PARTS);

test('on the settings page, a field inside a named part is taken, as the page binds it', () => {
  assert.equal(part('header.cta.text', 'text'), true);
  assert.equal(part('header.note', 'text'), true);
  assert.equal(part('header.cta', 'link'), true);
  assert.equal(part('header.logo', 'image'), true);
  assert.equal(part('footer.text', 'text'), true);
  assert.equal(part('footer.links', 'list'), true);
  assert.equal(part('popups.quote.title', 'text'), true);
});

test('on the settings page, nothing outside the named parts is taken: not other keys, not sections, not SEO or code injection', () => {
  for (const path of ['title', 'sections.0.value.heading', 'seo.title', 'codeInjection.head', 'header.nope', 'headerx.note', '__proto__.x']) assert.equal(part(path, 'text'), false, path);
  assert.equal(part('header.__proto__', 'text'), false);
  assert.equal(part('header._lock', 'text'), false, 'a lock marker never comes from a page');
  assert.equal(part('header.note', 'image'), false, 'a kind that does not match');
  assert.equal(part('header.cta.href', 'text'), false, 'an address is set in the panel');
  assert.equal(part('header.note', 'text', (p) => p.endsWith('.note')), false, 'a hidden field');
});

test('without parts, a path outside a section is still refused (an ordinary page)', () => {
  assert.equal(frameFieldOk({ path: 'header.note', kind: 'text' }, settingsRoot, settingsData, none), false);
  assert.equal(frameFieldOk({ path: 'sections.0.value.heading', kind: 'text' }, settingsRoot, settingsData, none), true);
  assert.deepEqual(frameFields([{ path: 'header.note', kind: 'text' }, { path: 'seo.title', kind: 'text' }], settingsRoot, settingsData, none, PARTS).map((f) => f.path), ['header.note']);
});

// ---- the fields of a JSON entry (config: a JSON collection's settings name top-level fields, core site-config.mjs pageFieldOf) ----

const authorData = {
  id: 'ann',
  name: 'Ann Example',
  bio: 'Writes about **data**.',
  avatar: '2024/ann.png',
  photo: { src: '2024/ann-big.png', alt: 'Ann' },
  website: 'https://ann.example',
  featured: true,
  email: 'ann@example.com',
  seo: { title: 'Ann' },
  sections: [{ discriminant: 'hero', value: { heading: 'Hi' } }],
};
const authorRoot = inferField(authorData);
const TOP = [
  { type: 'text', key: 'name' },
  { type: 'textarea', key: 'bio' },
  { type: 'image', key: 'avatar' },
  { type: 'image', key: 'photo.src', alt: 'photo.alt' },
  { type: 'switch', key: 'featured' },
  { type: 'text', key: 'website' },
];
const top = (path: string, kind: BoundField['kind'], hidden = none) => frameFieldOk({ path, kind }, authorRoot, authorData, hidden, null, TOP);

test('a JSON entry’s declared fields are taken from the page: text in place, a picture for the panel', () => {
  assert.equal(top('name', 'text'), true);
  assert.equal(top('bio', 'text'), true);
  assert.equal(top('avatar', 'image'), true, 'a picture kept as a path');
  assert.equal(top('photo.src', 'image'), true, 'a picture’s file, as declared');
  assert.equal(top('photo', 'image'), true, 'the picture’s object (its file and alt text)');
  assert.equal(top('sections.0.value.heading', 'text'), true, 'the sections are still taken');
});

test('a JSON entry: only declared fields, of a kind that fits; never an undeclared key, an address, SEO or a hidden one', () => {
  for (const path of ['email', 'id', 'seo.title', 'photo.alt', 'nope']) assert.equal(top(path, 'text'), false, path);
  assert.equal(top('name', 'image'), false, 'text is not a picture');
  assert.equal(top('avatar', 'text'), false, 'a picture’s file is set in the panel');
  assert.equal(top('photo.src', 'text'), false);
  assert.equal(top('featured', 'text'), false, 'a switch is set in the panel');
  assert.equal(top('name', 'list'), false);
  // a text or textarea field holds plain text: a page (or a forged message) that calls it rich or Markdown is not taken
  assert.equal(top('name', 'rich'), false, 'a text field taken as rich would let markup in');
  assert.equal(top('bio', 'rich'), false);
  assert.equal(top('bio', 'markdown'), false);
  assert.equal(top('name', 'text', (p) => p === 'name'), false, 'a hidden field');
  assert.equal(frameFieldOk({ path: 'name', kind: 'text' }, authorRoot, authorData, none), false, 'without declared fields: not taken, as before');
  const kept = frameFields([{ path: 'name', kind: 'text' }, { path: 'email', kind: 'text' }, { path: 'photo', kind: 'image' }], authorRoot, authorData, none, null, TOP);
  assert.deepEqual(kept.map((f) => f.path), ['name', 'photo']);
});

test('the declared field a page path stands for', () => {
  assert.equal(topFieldOf(TOP, 'name')?.key, 'name');
  assert.equal(topFieldOf(TOP, 'photo')?.key, 'photo.src');
  assert.equal(topFieldOf(TOP, 'photo.src')?.key, 'photo.src');
  assert.equal(topFieldOf(TOP, 'avatar.src'), null);
  assert.equal(topFieldOf(TOP, 'email'), null);
  assert.equal(topFieldOf([], 'name'), null);
});
