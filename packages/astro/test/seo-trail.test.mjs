// A page's breadcrumb trail for BreadcrumbList with no visible crumbs (src/seo/trail.mjs): the `trail` prop wins, then the
// page's own field, then the collection's rule (Home, the parent pages that exist, the page itself).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { breadcrumbsConfigOf, crumbsOf } from '@markstage/core/breadcrumbs';
import { normalizeConfig } from '../src/config.mjs';
import { headFor } from '../src/seo/index.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-trail-')));
const SITE = 'https://www.example.com';
let cfg;

const write = (rel, data) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), JSON.stringify(data));
};

before(() => {
  // pages of one JSON collection that give their own address, and posts and services under a template
  write('src/content/pages/services.json', { uri: '/services/', title: 'Our services' });
  write('src/content/pages/seo-audit.json', { uri: '/services/seo/audit/', title: 'SEO audit' });
  write('src/content/pages/seo.json', { uri: '/services/seo/', title: 'Search engine optimisation', draft: true });
  write('src/content/pages/about.json', { uri: '/about/', title: 'About' });
  write('src/content/pages/home.json', { uri: '/', title: 'Home page' });
  fs.mkdirSync(path.join(root, 'src/content/posts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/content/posts/hello.md'), '---\ntitle: Hello post\n---\n\nHi.\n');
  const page = { id: 'pages', format: 'json', dir: 'src/content/pages', url: '{uri}', fields: { url: 'uri' }, breadcrumbs: { names: { '/blog/': 'The blog' } } };
  cfg = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      head: {},
      locales: [
        { code: 'en-US', prefix: '', label: 'English', default: true },
        { code: 'fr-CA', prefix: '/fr', label: 'Français' },
      ],
      collections: [
        page,
        { id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', breadcrumbs: true },
        { id: 'plain', format: 'md', dir: 'src/content/plain', url: '/plain/{id}/' },
        { id: 'fieldonly', format: 'md', dir: 'src/content/fieldonly', url: '/f/{id}/', breadcrumbs: { path: false } },
      ],
    },
    root,
  );
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const crumbs = (m) => m.graph['@graph'].find((n) => n['@type'] === 'BreadcrumbList')?.itemListElement.map((i) => [i.name, i.item.replace(SITE, '')]);
const page = (uri, extra = {}) => ({ id: uri, data: { uri, title: extra.title ?? 'The page', ...extra } });

test('the rule: Home, each parent page that exists (live entries, or named), then the page itself', () => {
  // /services/seo/ is a draft and /services/ is a page: only the live one is a crumb; the draft would be a 404
  const m = headFor(cfg, { collection: 'pages', entry: page('/services/seo/audit/', { title: 'SEO audit' }) });
  assert.deepEqual(crumbs(m), [['Home', '/'], ['Our services', '/services/'], ['SEO audit', '/services/seo/audit/']]);
  assert.equal(m.graph['@graph'].find((n) => n['@type'] === 'WebPage').breadcrumb['@id'], `${SITE}/services/seo/audit/#breadcrumb`);
});

test('the rule names a parent no entry owns by `names`, and a parent that is another collection’s page by its title', () => {
  const post = { id: 'hello', data: { title: 'Hello post' } };
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'posts', entry: post })), [['Home', '/'], ['Hello post', '/blog/hello/']], 'the posts collection has no names: /blog/ is no crumb');
  const withNames = normalizeConfig({ siteName: 'E', siteUrl: SITE, head: {}, collections: [{ id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', breadcrumbs: { home: 'Start', names: { '/blog/': 'The blog' } } }] }, root);
  assert.deepEqual(crumbs(headFor(withNames, { collection: 'posts', entry: post })), [['Start', '/'], ['The blog', '/blog/'], ['Hello post', '/blog/hello/']]);
  // an entry of another collection that lives at /about/ names it
  const deeper = headFor(cfg, { collection: 'pages', entry: page('/about/team/', { title: 'Team' }) });
  assert.deepEqual(crumbs(deeper), [['Home', '/'], ['About', '/about/'], ['Team', '/about/team/']]);
});

test('the home page has no trail, and `home: false` leaves the Home crumb out', () => {
  assert.equal(crumbs(headFor(cfg, { collection: 'pages', entry: page('/') })), undefined);
  const noHome = normalizeConfig({ siteName: 'E', siteUrl: SITE, head: {}, collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages', url: '{uri}', breadcrumbs: { home: false } }] }, root);
  assert.deepEqual(crumbs(headFor(noHome, { collection: 'pages', entry: page('/services/seo/audit/') })), [['Our services', '/services/'], ['The page', '/services/seo/audit/']]);
});

test('a language copy: Home is the copy’s home page and the parents are in the copy', () => {
  const m = headFor(cfg, { collection: 'pages', entry: page('/services/seo/audit/', { title: 'Audit SEO' }), path: '/fr/services/seo/audit/' });
  assert.deepEqual(crumbs(m), [['Home', '/fr/'], ['Our services', '/fr/services/'], ['Audit SEO', '/fr/services/seo/audit/']]);
});

test('the page’s own field: crumbs as {name, path} (title, label, url and href work too), the page itself added last', () => {
  const entry = page('/guides/a/', {
    title: 'Guide A',
    breadcrumbs: [{ name: 'Home', path: '/' }, { title: 'Guides', url: '/guides/' }, { label: 'Series', href: '/guides/series/' }, 'junk', { name: 'no path' }, { path: 'relative/no' }],
  });
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'pages', entry })), [['Home', '/'], ['Guides', '/guides/'], ['Series', '/guides/series/'], ['Guide A', '/guides/a/']]);
  // a field that already ends with the page is not given the page twice
  const ends = page('/guides/a/', { breadcrumbs: [{ name: 'Home', path: '/' }, { name: 'Guide A, in full', path: '/guides/a/' }] });
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'pages', entry: ends })), [['Home', '/'], ['Guide A, in full', '/guides/a/']]);
});

test('a path alone in the field is named by the page that lives there, else by its last segment', () => {
  const entry = page('/guides/a/', { title: 'Guide A', breadcrumbs: ['/', '/services/', '/guides/'] });
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'pages', entry })), [['Home page', '/'], ['Our services', '/services/'], ['Guides', '/guides/'], ['Guide A', '/guides/a/']]);
});

test('source order: the `trail` prop, then the field, then the rule; an empty prop switches the trail off', () => {
  const entry = page('/services/seo/audit/', { title: 'SEO audit', breadcrumbs: [{ name: 'Field', path: '/field/' }] });
  const own = [{ name: 'Home', path: '/' }, { name: 'Prop', path: '/services/seo/audit/' }];
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'pages', entry, trail: own })), [['Home', '/'], ['Prop', '/services/seo/audit/']], 'the prop');
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'pages', entry })), [['Field', '/field/'], ['SEO audit', '/services/seo/audit/']], 'the field, over the rule');
  assert.equal(crumbs(headFor(cfg, { collection: 'pages', entry, trail: [] })), undefined, 'an empty prop is "no trail"');
  const { breadcrumbs: _gone, ...bare } = entry.data;
  assert.equal(crumbs(headFor(cfg, { collection: 'pages', entry: { id: 'x', data: bare } })).length, 3, 'with no field, the rule');
});

test('a collection without the setting, and a field with no rule, build no trail on their own', () => {
  assert.equal(crumbs(headFor(cfg, { collection: 'plain', entry: { id: 'a', data: { title: 'A', breadcrumbs: [{ name: 'X', path: '/x/' }] } } })), undefined);
  const entry = { id: 'a', data: { title: 'A' } };
  assert.equal(crumbs(headFor(cfg, { collection: 'fieldonly', entry })), undefined, 'path: false and no field value');
  const withField = { id: 'a', data: { title: 'A', breadcrumbs: [{ name: 'Up', path: '/up/' }] } };
  assert.deepEqual(crumbs(headFor(cfg, { collection: 'fieldonly', entry: withField })), [['Up', '/up/'], ['A', '/f/a/']]);
  assert.equal(crumbs(headFor(cfg, { path: '/loose/' })), undefined, 'a page with no collection');
});

test('a changed title shows in the next page’s trail (the page index is read again when a file changes)', () => {
  const file = path.join(root, 'src/content/pages/about.json');
  const entry = page('/about/team/', { title: 'Team' });
  assert.equal(crumbs(headFor(cfg, { collection: 'pages', entry }))[1][0], 'About');
  fs.writeFileSync(file, JSON.stringify({ uri: '/about/', title: 'About us, longer' }));
  assert.equal(crumbs(headFor(cfg, { collection: 'pages', entry }))[1][0], 'About us, longer');
});

test('the setting is checked when the site starts, in plain words', () => {
  const bad = (breadcrumbs) => breadcrumbsConfigOf({ id: 'posts', breadcrumbs }, (m) => {
    throw new Error(m);
  });
  assert.equal(bad(undefined), null);
  assert.equal(bad(false), null);
  assert.deepEqual(bad(true), { key: 'breadcrumbs', path: true, home: 'Home', names: {} });
  assert.deepEqual(bad({ key: 'trail', home: false, names: { '/a/': ' A ' } }), { key: 'trail', path: true, home: null, names: { '/a/': 'A' } });
  assert.throws(() => bad('path'), /must be true or an object/);
  assert.throws(() => bad({ rule: 1 }), /"rule" is not a setting/);
  assert.throws(() => bad({ key: 'a b' }), /key must be the field/);
  assert.throws(() => bad({ path: 'yes' }), /path must be true or false/);
  assert.throws(() => bad({ home: '' }), /home must be the name/);
  assert.throws(() => bad({ names: { blog: 'Blog' } }), /must be a path of the site/);
  assert.throws(() => bad({ names: { '/blog/': '' } }), /must be a name/);
  assert.throws(() => bad({ key: false, path: false }), /nothing to build a trail from/);
  assert.equal(crumbsOf('x'), null);
  assert.equal(crumbsOf([]), null);
});
