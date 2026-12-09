// Author files kept as a JSON collection too (docs/API-AUTHORS.md): an AI suggestion asked by a person below editor on
// another author's entry never sends that author's private email to the provider, whatever the kind (every kind reads
// the entry through one kit, ai/suggest.mjs entry()). From the independent review's probe. An autosave read back keeps
// the same rule (content/autosaves.mjs).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, makeFixture, startServer } from './helpers.mjs';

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
const EMAIL = 'ann.private@example.com';
const ANN = `{\n  "id": "ann",\n  "name": "Ann Example",\n  "bio": "Writes about data.",\n  "email": "${EMAIL}"\n}\n`;

describe('AI suggestions on an author file keep the private email out of the prompt', () => {
  const key = `sk-test-${crypto.randomBytes(16).toString('hex')}`;
  const before0 = process.env.MARKSTAGE_AI_KEY;
  const reply = (content) => new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  let fx, srv, contrib, ed;
  const sent = [];
  before(async () => {
    process.env.MARKSTAGE_AI_KEY = key;
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src/content/authors'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/ann.json'), ANN);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'An author');
    srv = await startServer(fx, {
      overrides: { collections: [], ai: { provider: 'openai', model: 'gpt-test-1', baseUrl: 'https://llm.example.test/v1', perMinute: 600, perDay: 100_000 } },
      core: await loadCore(),
      ai: { env: { MARKSTAGE_AI_KEY: key }, fetch: async (url, init) => (sent.push(String(init.body)), reply(JSON.stringify({ title: 'Ann Example', description: 'Writes about data.' }))) },
    });
    contrib = await as(srv, 'contributor', { authorSlug: 'bob' });
    ed = await as(srv, 'editor');
  });
  after(async () => {
    await srv?.close();
    if (before0 === undefined) delete process.env.MARKSTAGE_AI_KEY;
    else process.env.MARKSTAGE_AI_KEY = before0;
  });

  // every kind reads the entry through kit.entry(), so seo stands for them all
  test('seo, as a contributor: the prompt has the bio, never the email', async () => {
    for (const kind of ['seo']) {
      sent.length = 0;
      await contrib.post('/ai/suggest', { kind, collection: 'people', id: 'ann' });
      assert.ok(sent.length, `${kind}: the provider was asked`);
      assert.ok(sent.some((b) => b.includes('Writes about data.')), `${kind}: the prompt has the entry`);
      assert.ok(!sent.some((b) => b.includes(EMAIL)), `${kind}: the email stays out`);
    }
  });

  test('an editor sees the whole file, so the prompt may hold it', async () => {
    sent.length = 0;
    await ed.post('/ai/suggest', { kind: 'seo', collection: 'people', id: 'ann' });
    assert.ok(sent.some((b) => b.includes(EMAIL)));
  });

  // an autosave stands on the file: read back, it is the file with the person's changes, so it keeps the same rule
  test('an autosave read back, as a contributor: the changed bio, never the email', async () => {
    const src = (await contrib.get('/collections/people/entries/ann/source')).json;
    assert.ok(!src.source.includes(EMAIL), 'the source they were given has no email');
    const data = { ...JSON.parse(src.source), bio: 'Writes about maps.' };
    assert.equal((await contrib.put('/collections/people/entries/ann/autosave', { baseVersion: src.version, data })).status, 200);
    const list = (await contrib.get('/collections/people/entries/ann/autosaves')).json;
    assert.ok(list.length, 'a snapshot was kept');
    const one = await contrib.get(`/collections/people/entries/ann/autosaves/${list[0].id}`);
    assert.equal(one.status, 200);
    assert.match(one.json.source, /Writes about maps\./);
    assert.ok(!JSON.stringify(one.json).includes(EMAIL), 'the email stays out of the snapshot');
  });
});
