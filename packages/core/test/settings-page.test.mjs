// The site's settings as a real page (docs/SETTINGS-PAGE.md, core's settings-page.mjs): `settings: { collection, entry,
// page, parts }` is checked in plain words, normalized, and handed to the editor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, clientConfig, normalizeConfig } from '../src/site-config.mjs';

const ROOT = '/tmp/site';
const base = (settings) => ({ collections: [{ id: 'settings', format: 'json', dir: 'src/content/settings' }, { id: 'posts', format: 'md', dir: 'src/content/posts' }], ...(settings === undefined ? {} : { settings }) });
const norm = (settings) => normalizeConfig(base(settings), ROOT);
const refused = (settings, re) => assert.throws(() => norm(settings), (e) => e instanceof ConfigError && re.test(e.message), JSON.stringify(settings));

test('a site without settings has none, and tells the editor nothing', () => {
  const cfg = norm(undefined);
  assert.equal(cfg.settings, null);
  assert.equal('settings' in clientConfig(cfg), false);
});

test('the parts as a map or a list; names made from the keys when not given; the page defaults to the home page', () => {
  const a = norm({ collection: 'settings', entry: 'site', page: '/contact/', parts: { header: 'Header', popups: 'Pop-ups' } }).settings;
  assert.deepEqual(a, { collection: 'settings', entry: 'site', page: '/contact/', parts: [{ key: 'header', label: 'Header' }, { key: 'popups', label: 'Pop-ups' }] });
  const b = norm({ collection: 'settings', entry: 'site', parts: ['header', 'exitPopup', 'footer-links'] }).settings;
  assert.equal(b.page, '/');
  assert.deepEqual(b.parts.map((p) => p.label), ['Header', 'Exit popup', 'Footer links']);
});

test('the editor is told the entry, the page and the parts', () => {
  const cfg = norm({ collection: 'settings', entry: 'site', parts: { header: 'Header' } });
  assert.deepEqual(clientConfig(cfg).settings, { collection: 'settings', entry: 'site', page: '/', parts: [{ key: 'header', label: 'Header' }] });
});

test('what is not allowed is refused in plain words', () => {
  const ok = { collection: 'settings', entry: 'site', parts: ['header'] };
  refused('x', /must be \{ collection/);
  refused({ ...ok, collection: 'nope' }, /not a collection of this site/);
  refused({ ...ok, collection: 'posts' }, /must be a JSON collection/);
  refused({ ...ok, entry: 'Site Settings' }, /settings\.entry must be/);
  refused({ ...ok, entry: undefined }, /settings\.entry must be/);
  for (const page of ['contact', '//evil.example/', 'https://evil.example/', '/a/../b', '/a b/']) refused({ ...ok, page }, /settings\.page must be a path/);
  refused({ ...ok, parts: [] }, /must name the parts/);
  refused({ ...ok, parts: undefined }, /must name the parts/);
  refused({ ...ok, parts: ['header.cta'] }, /not a key of the entry/);
  refused({ ...ok, parts: ['__proto__'] }, /not a key of the entry|never edited from a page/);
  for (const key of ['seo', 'codeInjection', 'draft', 'author', '_lock']) refused({ ...ok, parts: [key] }, /never edited from a page/);
  refused({ ...ok, parts: ['header', 'header'] }, /named twice/);
  refused({ ...ok, parts: { header: '' } }, /must be a name/);
});
