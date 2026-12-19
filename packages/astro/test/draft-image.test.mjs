// The picture a draft names, for a schema with Astro's image() (src/draft-image.mjs): a picture file of the site and
// nothing else, whatever is written in its place.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { imageFile, importedImage, isImage, isRemote, namedImages, savedImages } from '../src/draft-image.mjs';

let top, root, entry;
const put = (p, text = 'x') => {
  const f = path.join(top, p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  return f;
};
before(() => {
  top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-draft-image-')));
  root = path.join(top, 'site');
  entry = put('site/src/content/pages/home.json');
  for (const p of ['site/src/content/pages/photo.png', 'site/src/assets/Big.JPG', 'site/src/assets/icon.svg', 'site/side.mjs', 'site/.env', 'site/.secret.png', 'site/.cache/a.png', 'site/node_modules/pkg/a.png', 'outside.png', 'site-two/a.png', 'site/src/content/pages/100%.png']) put(p);
  fs.mkdirSync(path.join(root, 'src/folder.png'));
  const link = (to, at) => fs.symlinkSync(path.join(top, to), path.join(top, at));
  link('outside.png', 'site/src/content/pages/out.png');
  link('site/.env', 'site/src/content/pages/env.png');
  link('site/side.mjs', 'site/src/content/pages/side.png');
  link('site/node_modules/pkg', 'site/src/content/pages/pkg');
  link('site/src/assets', 'site/src/content/pages/assets');
});
after(() => fs.rmSync(top, { recursive: true, force: true }));

test('a picture of the site: next to the entry, elsewhere in it, through a link that stays in it', () => {
  const at = (src) => imageFile(src, entry, root);
  assert.equal(at('./photo.png'), path.join(root, 'src/content/pages/photo.png'));
  assert.equal(at('photo.png'), path.join(root, 'src/content/pages/photo.png'));
  assert.equal(at('../../assets/Big.JPG'), path.join(root, 'src/assets/Big.JPG'));
  assert.equal(at('../../assets/icon.svg'), path.join(root, 'src/assets/icon.svg'));
  assert.equal(at('./assets/icon.svg'), path.join(root, 'src/assets/icon.svg'));
  assert.equal(at('100%.png'), path.join(root, 'src/content/pages/100%.png'));
});

test('anything else is no picture', () => {
  const no = [
    '../../../side.mjs', '../../../.env', '../../../.env?raw', './photo.png?raw', './photo.png?url', './photo.png#x', './photo.png?', '../../../side.mjs?x=.png', '../../../side.mjs#.png', '../../../side.mjs\0.png',
    '..\\..\\..\\side.mjs', './photo.png\0', './%70hoto.png', '%2e%2e/%2e%2e/%2e%2e/side.mjs', './gone.png', '', '.', '..',
    '../../../../outside.png', '../../../../site-two/a.png', './out.png', './env.png', './side.png', './pkg/a.png',
    '../../../node_modules/pkg/a.png', '../../../.secret.png', '../../../.cache/a.png', '../../folder.png',
    'data:text/javascript,1.png', 'file:///etc/x.png', 'node:fs', 'virtual:x.png', 'javascript:x.png',
  ];
  for (const src of no) assert.equal(imageFile(src, entry, root), null, JSON.stringify(src));
  assert.equal(imageFile('./photo.png', undefined, root), null, 'an entry of no file');
});

test('a picture named as an import is: the file found for the name is held to the same rules', async () => {
  const asked = [];
  // an alias "~" for src, "/…" from the site's folder, and what is asked for as it stands
  const resolve = async (name, importer) => {
    asked.push(name);
    assert.equal(importer, entry);
    return name.startsWith('~/') ? path.join(root, 'src', name.slice(2)) : name.startsWith('/') ? path.join(root, name) : path.join(top, name);
  };
  const at = (src, r = resolve) => importedImage(src, entry, root, r);
  for (const name of ['~/assets/icon.svg', '/src/assets/icon.svg']) assert.equal(await at(name), path.join(root, 'src/assets/icon.svg'));
  for (const no of ['~/content/pages/out.png', '~/content/pages/env.png', '~/content/pages/side.png', '~/content/pages/pkg/a.png', '~/folder.png', '~/gone.png', '/.secret.png', '/.cache/a.png', '/node_modules/pkg/a.png', 'outside.png', 'site-two/a.png']) assert.equal(await at(no), null, no);
  asked.length = 0;
  for (const no of ['~/../side.mjs', '~/../.env', '~/assets/icon.svg?raw', '~/assets/icon.svg#x', 'data:text/javascript,1.png', 'node:x.png', 'virtual:x.png', '~\\assets\\icon.svg', '~/%61ssets/icon.svg', `~/${'a'.repeat(1000)}.png`, '']) assert.equal(await at(no), null, no);
  assert.deepEqual(asked, [], 'nothing that is no plain name of a picture is even looked for');
  for (const odd of [null, 'virtual.png', '\0virtual:x.png', `${root}/src/assets/icon.svg?raw`]) assert.equal(await at('~/x.png', async () => odd), null);
  assert.equal(await at('~/x.png', () => Promise.reject(new Error('no'))), null);
  assert.equal(await importedImage('~/assets/icon.svg', entry, root, undefined), null);
});

test('the saved pictures by the names in the entry’s file, only where the picture is that file', () => {
  const pic = (name) => ({ src: `/@fs/x/${name}?origWidth=1`, width: 1, height: 1, format: 'png' });
  const raw = { a: [{ photo: '~/assets/a b.png' }, { photo: './new.png' }], words: 'a.png', gone: { x: './c.png' } };
  const data = { a: [{ photo: pic('a%20b.png') }, { photo: pic('old.png') }], words: 'a.png' };
  const m = namedImages(raw, data);
  assert.deepEqual([...m.keys()], ['~/assets/a b.png']);
  assert.equal(namedImages(null, data).size, 0);
});

test('a picture of another site stays the address it is; one of this site is a file, never an address', () => {
  for (const src of ['https://example.com/a.png?b#c', '//example.com/a.png']) assert.equal(isRemote(src), true, src);
  for (const src of ['/img/a.png', '/@fs/etc/x.png', '/__open-in-editor?file=x', 'https://example.com/\0', '//example.com\\a.png', 'a.png', 'data:image/png,x']) assert.equal(isRemote(src), false, JSON.stringify(src));
});

test('only what is a picture’s own description counts as one', () => {
  const ok = { src: '/@fs/x/a.png?origWidth=1', width: 1, height: 2, format: 'png' };
  assert.equal(isImage(ok), true);
  for (const bad of [null, 'text', {}, { ...ok, src: 3 }, { ...ok, width: 0 }, { ...ok, height: '2' }, { ...ok, format: 'js' }, { ...ok, src: '' }]) assert.equal(isImage(bad), false);
});

test('the pictures the saved entry holds already, by their address, also an SVG Astro made a component', () => {
  const svg = Object.assign(() => {}, { src: '/@fs/a.svg', width: 1, height: 1, format: 'svg' });
  const png = { src: '/@fs/a.png', width: 1, height: 1, format: 'png' };
  const data = { a: [{ photo: png }], b: { icon: svg }, when: new Date(), n: null };
  data.self = data;
  const m = savedImages(data);
  assert.equal(m.get('/@fs/a.svg'), svg);
  assert.equal(m.get('/@fs/a.png'), png);
  assert.equal(m.size, 2);
});
