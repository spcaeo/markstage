// A build knows nothing of unsaved changes (issue #35): the site built with draftOf() in its route is, byte for byte,
// the site built without it, and none of the code that reads a draft is in what is built.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { buildSite } from './build-site.mjs';
import { copySite } from './draft-support.mjs';

const ROUTE = 'src/pages/[...slug].astro';
let site;
const saved = {};
const ENV = ['MARKSTAGE_PREVIEW', 'MARKSTAGE_EDITOR', 'MARKSTAGE_DRAW_KEY'];

before(() => {
  for (const k of ENV) (saved[k] = process.env[k]), delete process.env[k];
  site = copySite();
});
after(() => {
  site?.remove();
  for (const k of ENV) if (saved[k] !== undefined) process.env[k] = saved[k];
});

/** Every built file: path -> its hash and text. */
function filesOf(dir) {
  const out = {};
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const f = path.join(e.parentPath, e.name);
    out[path.relative(dir, f)] = fs.readFileSync(f);
  }
  return out;
}
const build = async (name) => {
  await buildSite({ root: site.dir, outDir: site.file(name), logLevel: 'error' });
  return filesOf(site.file(name));
};

test('a build with draftOf() is byte for byte the build without it, and holds none of its code', { timeout: 240_000 }, async () => {
  const withIt = await build('dist-with');
  const route = site.read(ROUTE);
  const without = route.replace(/^import \{ draftOf \}.*\n/m, '').replace(/^import \{ page as schema \}.*\n/m, '').replace('await draftOf(Astro.props.page, { schema })', 'Astro.props.page');
  assert.doesNotMatch(without, /draftOf|schema/);
  fs.writeFileSync(site.file(ROUTE), without);
  const plain = await build('dist-without');

  const hashes = (files) => Object.fromEntries(Object.entries(files).sort().map(([f, b]) => [f, crypto.createHash('sha256').update(b).digest('hex')]));
  assert.ok(withIt['index.html'] && withIt['about/index.html'], 'the pages were built');
  assert.deepEqual(hashes(withIt), hashes(plain));
  for (const [f, b] of Object.entries(withIt)) assert.doesNotMatch(b.toString('latin1'), /draftOf|markstage\.draft|readDraft|__markstage|data-ms-/, f);
});

test('draftOf() outside the dev server gives back the very same entry, even where a draft is set', async () => {
  // as a build sees it: import.meta.env.DEV is false
  const src = fs.readFileSync(new URL('../src/draft.mjs', import.meta.url), 'utf8').replaceAll('import.meta.env.DEV', 'false');
  const { draftOf } = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  const entry = { id: 'a', collection: 'pages', data: {} };
  assert.equal(await draftOf(entry, {}), entry);
});
