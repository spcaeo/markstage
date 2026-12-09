// The fields of a JSON entry and the author folder kept as a collection too (docs/CONFIG.md "Fields of a JSON entry",
// docs/API-AUTHORS.md): the rules the Authors screen keeps hold on the entry routes as well, and what a declared field
// holds is checked by the server. From the independent review's probes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, makeFixture, readFile, startServer } from './helpers.mjs';

const SITE_CONFIG = `export default {
  authors: true,
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
    { id: 'people', label: 'Authors', format: 'json', dir: 'src/content/authors', url: '/author/{id}/', fields: { title: 'name' },
      settings: [{ type: 'text', key: 'name' }, { type: 'textarea', key: 'bio' }, { type: 'image', key: 'avatar', label: 'Photo' }] },
    { id: 'cats', label: 'Categories', format: 'json', dir: 'src/content/categories', url: '/category/{id}/',
      settings: [{ type: 'text', key: 'heading', max: 40 }, { type: 'textarea', key: 'blurb' }, { type: 'select', key: 'tone', options: [['a', 'A'], ['b', 'B']] },
        { type: 'switch', key: 'featured' }, { type: 'image', key: 'photo.src', alt: 'photo.alt' }] },
  ],
};
`;
const person = (id, name) => `{\n  "id": "${id}",\n  "name": "${name}"\n}\n`;
const ANN = '{\n  "id": "ann",\n  "name": "Ann Example",\n  "bio": "Writes about data.",\n  "avatar": "2024/ann.png"\n}\n';
const CAT = '{\n  "title": "Odd",\n  "heading": "Old heading",\n  "photo": { "src": "2024/o.png", "alt": "O" }\n}\n';

describe('fields of a JSON entry: the rules on every route', () => {
  let fx, srv, ed, author;
  const version = async (c, id) => (await ed.get(`/collections/${c}/entries/${id}`)).json.version;
  const exists = (rel) => fs.existsSync(path.join(fx.site, rel));

  before(async () => {
    fx = makeFixture({ checks: false });
    for (const d of ['src/content/authors', 'src/content/categories']) fs.mkdirSync(path.join(fx.site, d), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/ann.json'), ANN);
    // bob and carol have posts in the fixture (bob-draft, carol-draft); dave has none
    for (const [id, name] of [['bob', 'Bob'], ['carol', 'Carol'], ['dave', 'Dave']]) fs.writeFileSync(path.join(fx.site, `src/content/authors/${id}.json`), person(id, name));
    fs.writeFileSync(path.join(fx.site, 'src/content/categories/odd.json'), CAT);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Authors and a category');
    srv = await startServer(fx, { core: await loadCore(), overrides: { collections: [] } });
    ed = await as(srv, 'editor');
    author = await as(srv, 'author', { authorSlug: 'ann' });
  });
  after(() => srv?.close());

  test('an author whose posts name them is not deleted through the entry routes (the Authors screen’s rule)', async () => {
    const del = await ed.del(`/collections/people/entries/bob?version=${await version('people', 'bob')}`);
    assert.equal(del.status, 409, del.text);
    assert.equal(del.json.error, 'author-has-posts');
    assert.match(del.json.message, /One entry names this author\. Give them to another author first/);
    assert.ok(exists('src/content/authors/bob.json'));
    // the trash of many entries at once keeps the same rule, for that entry
    const bulk = await ed.post('/site/bulk', { action: 'trash', entries: [{ collection: 'people', id: 'bob', version: await version('people', 'bob') }] });
    assert.ok(exists('src/content/authors/bob.json'), bulk.text);
    // an author with no posts goes, as on the Authors screen
    const free = await ed.del(`/collections/people/entries/dave?version=${await version('people', 'dave')}`);
    assert.equal(free.status, 200, free.text);
    assert.ok(!exists('src/content/authors/dave.json'));
  });

  test('an author is not given a new id through the entry routes: posts or none, the Authors screen renames', async () => {
    const mv = await ed.post('/collections/people/entries/carol/move', { version: await version('people', 'carol'), newId: 'carolyn' });
    assert.equal(mv.status, 409, mv.text);
    assert.equal(mv.json.error, 'author-has-posts');
    assert.match(readFile(fx, 'src/content/blog/carol-draft.md'), /author: carol/);
    assert.ok(!exists('src/content/authors/carolyn.json'));
    const many = await ed.post('/site/move', { moves: [{ collection: 'people', id: 'carol', version: await version('people', 'carol'), newId: 'carolyn' }] });
    assert.equal(many.status, 422, many.text);
    assert.match(many.json.problems[0].message, /One entry names this author/);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/erin.json'), person('erin', 'Erin'));
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Erin');
    const none = await ed.post('/collections/people/entries/erin/move', { version: await version('people', 'erin'), newId: 'erin-two' });
    assert.equal(none.status, 409, none.text);
    assert.equal(none.json.error, 'author-rename');
    assert.ok(exists('src/content/authors/erin.json'));
  });

  test('what a declared field holds is checked: text a string within its limit, a select one of its options, a switch true or false', async () => {
    const put = async (path, value) => ed.put('/collections/cats/entries/odd', { version: await version('cats', 'odd'), changes: [{ path, value }] });
    const refused = [
      ['tone', 'zzz', /“Tone” is one of: A, B/],
      ['featured', 'yes', /“Featured” is true or false/],
      ['heading', { evil: 1 }, /“Heading” is text/],
      ['heading', 'x'.repeat(41), /“Heading” is at most 40 characters/],
      ['blurb', 'x'.repeat(5001), /“Blurb” is at most 5000 characters/],
      ['photo.src', 7, /“Photo” is the picture’s file or address/],
    ];
    for (const [path, value, re] of refused) {
      const r = await put(path, value);
      assert.equal(r.status, 422, `${path}: ${r.text}`);
      assert.match(r.json.message, re);
      assert.ok(r.json.fields[path], path);
    }
    assert.equal(readFile(fx, 'src/content/categories/odd.json'), CAT, 'nothing written');
    for (const [path, value] of [['tone', 'b'], ['featured', true], ['heading', 'x'.repeat(40)], ['blurb', 'Short.'], ['photo.src', '2025/n.png']]) {
      const r = await put(path, value);
      assert.equal(r.status, 200, `${path}: ${r.text}`);
    }
    // the whole data sent at once is checked the same way
    const e = (await ed.get('/collections/cats/entries/odd')).json;
    const whole = await ed.put('/collections/cats/entries/odd', { version: e.version, data: { ...e.data, featured: 'no' } });
    assert.equal(whole.status, 422, whole.text);
    // an author's bio keeps the Authors screen's limit
    const bio = await ed.put('/collections/people/entries/ann', { version: await version('people', 'ann'), changes: [{ path: 'bio', value: 'x'.repeat(20_001) }] });
    assert.equal(bio.status, 422, bio.text);
  });

  test('the Authors screen refuses a photo address that hides a script, as an entry save does', async () => {
    for (const photo of ['java\tscript:alert(1)', '&#106;avascript:alert(1)', 'JAVASCRIPT&colon;alert(1)', ' javascript:alert(1)']) {
      const v = (await author.get('/authors/ann')).json.author.version;
      const r = await author.put('/authors/ann', { version: v, photo });
      assert.equal(r.status, 422, `${JSON.stringify(photo)}: ${r.text}`);
    }
    assert.match(readFile(fx, 'src/content/authors/ann.json'), /"avatar": "2024\/ann\.png"/);
  });
});
