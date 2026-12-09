// The fields of a JSON entry on the server (core site-config.mjs pageFieldOf, docs/CONFIG.md "Fields of a JSON entry"): a JSON
// collection that declares top-level fields (an author's name, bio and photo; a category page's heading and picture)
// saves them through the one entry save: each change is that key only in the file, one commit; a role that may not
// edit the entry may not change them; a picture's file is a link and passes the link check whatever its key; and author
// files kept as a collection too keep the Authors screen's rules on either path, with no edit lost between the two.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, makeFixture, readFile, startServer } from './helpers.mjs';

const SITE_CONFIG = `export default {
  authors: true,
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/', settings: [{ type: 'image', key: 'cover', label: 'Cover' }] },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
    { id: 'people', label: 'Authors', format: 'json', dir: 'src/content/authors', url: '/author/{id}/', fields: { title: 'name' },
      settings: [{ type: 'text', key: 'name' }, { type: 'textarea', key: 'bio' }, { type: 'image', key: 'avatar', label: 'Photo' }, { type: 'text', key: 'website' }] },
    { id: 'categories', label: 'Categories', format: 'json', dir: 'src/content/categories', url: '/category/{id}/',
      settings: [{ type: 'text', key: 'heading' }, { type: 'image', key: 'photo.src', alt: 'photo.alt' }] },
  ],
};
`;
const ANN = '{\n  "id": "ann",\n  "name": "Ann Example",\n  "designation": "Editor",\n  "bio": "Writes about data.",\n  "avatar": "2024/ann.png"\n}\n';
const DATA = '{\n  "title": "Data",\n  "heading": "All about data",\n  "photo": {\n    "src": "2024/data.png",\n    "alt": "Charts"\n  }\n}\n';

describe('the fields of a JSON entry, saved on the server', () => {
  let fx, srv, ed, author;
  const ann = () => readFile(fx, 'src/content/authors/ann.json');
  const lastDiff = () =>
    fx
      .git('show', '--format=', '--unified=0', 'HEAD')
      .split('\n')
      .filter((l) => /^[-+] /.test(l));
  const version = async (c, id) => (await ed.get(`/collections/${c}/entries/${id}`)).json.version;

  before(async () => {
    fx = makeFixture({ checks: false });
    for (const d of ['src/content/authors', 'src/content/categories']) fs.mkdirSync(path.join(fx.site, d), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/ann.json'), ANN);
    fs.writeFileSync(path.join(fx.site, 'src/content/categories/data.json'), DATA);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Authors and categories');
    srv = await startServer(fx, { core: await loadCore(), overrides: { collections: [] } });
    ed = await as(srv, 'editor');
    author = await as(srv, 'author', { authorSlug: 'ann' });
  });
  after(() => srv?.close());

  test('a declared text field is saved as that one change: one line of the file, one commit', async () => {
    const r = await ed.put('/collections/people/entries/ann', { version: await version('people', 'ann'), changes: [{ path: 'name', value: 'Ann B. Example' }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(ann(), ANN.replace('"Ann Example"', '"Ann B. Example"'));
    assert.deepEqual(lastDiff(), ['-  "name": "Ann Example",', '+  "name": "Ann B. Example",']);
  });

  test('a picture kept as an object: only its file changes', async () => {
    const r = await ed.put('/collections/categories/entries/data', { version: await version('categories', 'data'), changes: [{ path: 'photo.src', value: '2025/data-new.png' }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(lastDiff(), ['-    "src": "2024/data.png",', '+    "src": "2025/data-new.png",']);
  });

  test('a role that may not edit the entry may not change its fields', async () => {
    const before = ann();
    const r = await author.put('/collections/people/entries/ann', { version: await version('people', 'ann'), changes: [{ path: 'bio', value: 'Mine' }] });
    assert.equal(r.status, 403);
    assert.equal(ann(), before);
  });

  test('a picture’s file is a link, whatever its key: an unsafe one is refused', async () => {
    const before = ann();
    for (const value of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', ' JaVaScRiPt:x']) {
      const r = await ed.put('/collections/people/entries/ann', { version: await version('people', 'ann'), changes: [{ path: 'avatar', value }] });
      assert.equal(r.status, 422, value);
      assert.match(r.json.error?.message ?? r.json.message ?? r.text, /Links must start with http/);
    }
    const obj = await ed.put('/collections/categories/entries/data', { version: await version('categories', 'data'), changes: [{ path: 'photo.src', value: 'javascript:alert(1)' }] });
    assert.equal(obj.status, 422);
    assert.equal(ann(), before);
    // the same class in an article's cover (a Post settings image field): refused too
    const post = (await ed.get('/collections/posts/entries/bob-draft')).json;
    const cover = await ed.put('/collections/posts/entries/bob-draft', { version: post.version, frontmatter: { cover: 'javascript:alert(1)' } });
    assert.equal(cover.status, 422);
    const fine = await ed.put('/collections/posts/entries/bob-draft', { version: post.version, frontmatter: { cover: '2024/cover.png' } });
    assert.equal(fine.status, 200, JSON.stringify(fine.json));
  });

  test('author files kept as a collection: the Authors screen’s rules hold on the entry save too', async () => {
    const before = ann();
    const save = async (changes) => ed.put('/collections/people/entries/ann', { version: await version('people', 'ann'), changes });
    const empty = await save([{ path: 'name', value: '' }]);
    assert.equal(empty.status, 422);
    assert.match(JSON.stringify(empty.json), /Give the author a name/);
    const site = await save([{ path: 'website', value: 'not an address' }]);
    assert.equal(site.status, 422);
    assert.match(JSON.stringify(site.json), /https:\/\//);
    assert.equal(ann(), before, 'nothing written');
    const ok = await save([{ path: 'website', value: 'https://ann.example' }]);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
  });

  test('the Authors screen and the entry save: one file, one version; a save from an old copy is a conflict, never a lost edit', async () => {
    const v = await version('people', 'ann');
    const screen = await ed.get('/authors/ann');
    assert.equal(screen.json.author.version, v, 'the same version on both paths');
    const put = await ed.put('/authors/ann', { version: v, role: 'Editor in chief' });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    const late = await ed.put('/collections/people/entries/ann', { version: v, changes: [{ path: 'bio', value: 'Late words.' }] });
    assert.equal(late.status, 409);
    assert.match(ann(), /"designation": "Editor in chief"/, 'the Authors screen’s change is kept');
    const now = await version('people', 'ann');
    const entry = await ed.put('/collections/people/entries/ann', { version: now, changes: [{ path: 'bio', value: 'New words.' }] });
    assert.equal(entry.status, 200);
    const stale = await ed.put('/authors/ann', { version: now, role: 'Writer' });
    assert.equal(stale.status, 409, 'the Authors screen sees the entry save');
    const shown = (await ed.get('/authors/ann')).json.author;
    assert.equal(shown.bio, 'New words.');
    assert.equal(shown.role, 'Editor in chief');
  });
});
