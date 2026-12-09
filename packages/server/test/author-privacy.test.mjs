// Author files kept as a JSON collection too (docs/API-AUTHORS.md "Author files as a JSON collection too"): what the
// Authors screen hides from a person (another author's email, for anyone below editor) stays hidden on every other way
// to the file: the entry, its source, its download, its revisions and compares, and the MCP's reads and search. The
// rule is the Authors screen's own (editors and above, and the author themselves, see all). A save by such a person
// keeps the hidden fields in the file as they were: not sent, so never wiped, by whichever route the text comes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, makeFixture, readFile, startServer } from './helpers.mjs';
import { mcpClient, mcpToken } from './mcp-support.mjs';

const SITE_CONFIG = `export default {
  authors: true,
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
    { id: 'people', label: 'Authors', format: 'json', dir: 'src/content/authors', url: '/author/{id}/', fields: { title: 'name' },
      settings: [{ type: 'text', key: 'name' }, { type: 'textarea', key: 'bio' }] },
  ],
};
`;
const ANN = '{\n  "id": "ann",\n  "name": "Ann Example",\n  "bio": "Writes about data.",\n  "email": "ann@example.com"\n}\n';
// a role below editor that may still change author entries (a custom role): its saves must keep the email
const PEOPLE_EDITOR = {
  id: 'people-editor',
  name: 'People editor',
  base: 'contributor',
  rules: [{ id: 'people', name: 'Edits the author entries', action: ['entry.edit', 'entry.create'], collections: ['people'], effect: 'allow' }],
};

describe('author files as a collection: what the Authors screen hides stays hidden', () => {
  let fx, srv, admin, ed, contrib, ann, keeper;
  const file = () => readFile(fx, 'src/content/authors/ann.json');
  const EMAIL = 'ann@example.com';

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src/content/authors'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/ann.json'), ANN);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'An author');
    srv = await startServer(fx, { core: await loadCore(), overrides: { collections: [] } });
    admin = await as(srv, 'administrator');
    ed = await as(srv, 'editor');
    contrib = await as(srv, 'contributor', { authorSlug: 'bob' });
    ann = await as(srv, 'author', { authorSlug: 'ann' });
    keeper = await as(srv, 'contributor', { authorSlug: 'cara' });
    assert.equal((await admin.post('/roles', PEOPLE_EDITOR)).status, 201);
    assert.equal((await admin.patch(`/users/${keeper.user.id}`, { customRole: 'people-editor' })).status, 200);
  });
  after(() => srv?.close());

  test('the Authors screen’s rule: a contributor gets no email, the editor and the author herself do', async () => {
    assert.equal((await contrib.get('/authors/ann')).json.author.email, undefined, 'the Authors screen hides it');
    const e = await contrib.get('/collections/people/entries/ann');
    assert.equal(e.status, 200);
    assert.equal(e.json.data.email, undefined);
    assert.equal(e.json.data.name, 'Ann Example', 'the rest is there');
    assert.equal((await ed.get('/collections/people/entries/ann')).json.data.email, EMAIL);
    assert.equal((await ann.get('/collections/people/entries/ann')).json.data.email, EMAIL, 'her own');
  });

  test('every other way to the file hides it too: source, download, revisions, compare', async () => {
    const src = await contrib.get('/collections/people/entries/ann/source');
    assert.equal(src.status, 200);
    assert.doesNotMatch(src.json.source, /ann@example/);
    assert.match(src.json.source, /"bio": "Writes about data\."/);
    const dl = await contrib.get('/collections/people/entries/ann/download');
    assert.doesNotMatch(dl.text, /ann@example/);
    const revs = (await contrib.get('/collections/people/entries/ann/revisions')).json;
    const rev = await contrib.get(`/collections/people/entries/ann/revisions/${revs[0].sha}`);
    assert.doesNotMatch(JSON.stringify(rev.json), /ann@example/);
    const cmp = await contrib.get(`/collections/people/entries/ann/compare?from=${revs[0].sha}&to=current&docs=1`);
    assert.equal(cmp.status, 200);
    assert.doesNotMatch(JSON.stringify(cmp.json), /ann@example/);
    assert.match(JSON.stringify((await ed.get('/collections/people/entries/ann/source')).json), /ann@example/, 'an editor sees the file as it is');
  });

  test('the MCP reads as the person: no email in get_entry or search', async () => {
    const agent = mcpClient(srv.base, await mcpToken(contrib, ['mcp:read']));
    const got = await agent.tool('get_entry', { collection: 'people', id: 'ann' });
    assert.equal(got.ok, true, got.text);
    assert.doesNotMatch(got.data.source, /ann@example/);
    const found = await agent.tool('search', { q: 'ann@example' });
    assert.equal(found.ok, true, found.text);
    assert.deepEqual(found.data.items, []);
    const edAgent = mcpClient(srv.base, await mcpToken(ed, ['mcp:read']));
    assert.match((await edAgent.tool('get_entry', { collection: 'people', id: 'ann' })).data.source, /ann@example/);
  });

  test('a release holding the author file, and a duplicate of it, hide it too', async () => {
    const r = (await ed.post('/releases', { name: 'Author update' })).json;
    const v = (await ed.get('/collections/people/entries/ann')).json.version;
    const added = await ed.post(`/releases/${r.id}/items`, { kind: 'entry', collection: 'people', id: 'ann', version: v, changes: [{ path: 'designation', value: 'Editor' }] });
    assert.equal(added.status, 201, added.text);
    const iid = added.json.item.id;
    assert.match(JSON.stringify((await ed.get(`/releases/${r.id}/items/${iid}`)).json), /ann@example/, 'the editor reviews the file as it is');
    const item = await contrib.get(`/releases/${r.id}/items/${iid}`);
    assert.equal(item.status, 200);
    assert.doesNotMatch(JSON.stringify(item.json), /ann@example/);
    assert.match(item.json.text, /"designation": "Editor"/);
    const raw = await contrib.get(`/releases/${r.id}/items/${iid}/file`);
    assert.equal(raw.status, 200);
    assert.doesNotMatch(raw.text, /ann@example/);
    assert.equal((await ed.del(`/releases/${r.id}/items/${iid}`)).status, 200);
    // a copy made by someone who may not see it does not carry it over (the copy could be their own)
    const copy = await keeper.post('/collections/people/entries/ann/duplicate', { id: 'cara' });
    assert.equal(copy.status, 201, copy.text);
    assert.doesNotMatch(readFile(fx, 'src/content/authors/cara.json'), /ann@example/);
  });

  test('a save by someone who cannot see the email keeps it in the file, by every route', async () => {
    const view = async () => (await keeper.get('/collections/people/entries/ann')).json;
    // the changes the pages editor sends
    let e = await view();
    assert.equal(e.can.edit, true);
    assert.equal(e.data.email, undefined);
    const r1 = await keeper.put('/collections/people/entries/ann', { version: e.version, changes: [{ path: 'bio', value: 'Writes about charts.' }] });
    assert.equal(r1.status, 200, r1.text);
    assert.match(file(), /"bio": "Writes about charts\."/);
    assert.match(file(), /"email": "ann@example\.com"/);
    // the whole data, as they were given it (no email)
    e = await view();
    const r2 = await keeper.put('/collections/people/entries/ann', { version: e.version, data: { ...e.data, bio: 'Writes about maps.' } });
    assert.equal(r2.status, 200, r2.text);
    assert.match(file(), /"bio": "Writes about maps\."/);
    assert.match(file(), /"email": "ann@example\.com"/);
    // the source, as they were given it (no email)
    const s = (await keeper.get('/collections/people/entries/ann/source')).json;
    const r3 = await keeper.put('/collections/people/entries/ann/source', { version: s.version, source: s.source.replace('Writes about maps.', 'Writes about tables.') });
    assert.equal(r3.status, 200, r3.text);
    assert.match(file(), /"bio": "Writes about tables\."/);
    assert.match(file(), /"email": "ann@example\.com"/);
    // a change that names the email itself leaves it as it was
    e = await view();
    await keeper.put('/collections/people/entries/ann', { version: e.version, changes: [{ path: 'email', value: 'evil@example.com' }] });
    assert.match(file(), /"email": "ann@example\.com"/);
    assert.equal(file(), ANN.replace('Writes about data.', 'Writes about tables.'), 'the file is as it was, but for the bio');
  });
});
