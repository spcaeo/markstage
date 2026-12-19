// A Markdown file whose fields start in an unusual way (a byte order mark, a blank line first, no line after the
// closing `---`) opens with its fields and saves in place; one whose fields cannot be read is refused in plain words
// and stays as it was (issue #32). With the real converter, over the API.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, makeFixture, readFile, startServer, writeFile } from './helpers.mjs';

const HEAD = "---\ntitle: Winter offer\nauthor: alice\ndate: '2026-12-01T10:00:00+00:00'\n---";
const POST = `${HEAD}\n\nFirst words.\n`;
const FORMS = { bom: `\uFEFF${POST}`, 'bom-windows': `\uFEFF${POST.replace(/\n/g, '\r\n')}`, 'blank-first': `\n${POST}`, 'ends-at-dashes': HEAD };
const BROKEN = { 'no-end': POST.replace('\n---\n\n', '\n\n'), dots: POST.replace('\n---\n\n', '\n...\n\n') };
const file = (id) => `src/content/blog/${id}.md`;
const at = (id) => `/collections/posts/entries/${id}`;

describe('fields at the top of a file', () => {
  let fx, srv, ed;
  before(async () => {
    fx = makeFixture();
    for (const [id, text] of Object.entries({ ...FORMS, ...BROKEN })) writeFile(fx, file(id), text);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Posts from another program');
    srv = await startServer(fx, { core: await loadCore() });
    ed = await as(srv, 'editor');
  });
  after(() => srv.close());

  for (const [id, text] of Object.entries(FORMS))
    test(`${id}: listed by its title, opened with its fields, and only the title changes`, async () => {
      const list = (await ed.get('/collections/posts/entries?pageSize=100')).json.items;
      assert.equal(list.find((i) => i.id === id).title, 'Winter offer');
      const e = (await ed.get(at(id))).json;
      assert.equal(e.frontmatter.title, 'Winter offer');
      assert.doesNotMatch(JSON.stringify(e.doc), /Winter offer/, 'the fields are not in the text');
      const out = await ed.put(at(id), { version: e.version, doc: e.doc, frontmatter: { title: 'Spring offer' } });
      assert.equal(out.status, 200, out.text);
      assert.equal(readFile(fx, file(id)), text.replace('Winter offer', 'Spring offer'));
    });

  for (const [id, text] of Object.entries(BROKEN))
    test(`${id}: refused in plain words, and the file stays as it was`, async () => {
      const opened = await ed.get(at(id));
      assert.equal(opened.status, 422, opened.text);
      assert.match(opened.json.message, /only ---/);
      const version = (await ed.get(`${at(id)}/source`)).json?.version;
      const out = await ed.put(at(id), { version, frontmatter: { title: 'Spring offer' } });
      assert.ok(out.status === 422 || out.status === 409, out.text);
      assert.equal(readFile(fx, file(id)), text);
    });
});
