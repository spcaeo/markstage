// A JSON collection with the site's own Astro schema (site config `schema: {astro: true}`): the editor gets dropdowns
// and every section type from the zod schemas, a save leaves out what zod fills in, and `markstage-server validate`
// runs the same schema on the files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { checkEntries, validateCommand } from '../src/content/check-cli.mjs';
import { as, makeFixture, readFile, startServer, writeFile } from './helpers.mjs';

const REPO_MODULES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'node_modules');

const CONTENT_CONFIG = `import { defineCollection, reference, z } from 'astro:content';
const hero = z.object({
  heading: z.string(),
  lead: z.string().optional(),
  tone: z.enum(['light', 'dark']).default('light'),
  button: z.object({ text: z.string(), href: z.string(), external: z.boolean().default(false) }).optional(),
});
const pages = defineCollection({
  schema: ({ image }) => z.object({
    title: z.string(),
    uri: z.string(),
    cover: image().optional(),
    sections: z.array(z.discriminatedUnion('discriminant', [
      z.object({ discriminant: z.literal('hero'), value: hero }),
      z.object({ discriminant: z.literal('faq'), value: z.object({ items: z.array(z.object({ q: z.string(), a: z.string() })).default([]) }) }),
    ])),
  }),
});
export const collections = { pages };
`;

const SITE_CONFIG = `export default {
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
  ],
  schema: { astro: true },
};
`;

function siteWithAstroSchema() {
  const fx = makeFixture({ checks: false });
  fs.mkdirSync(path.join(fx.site, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fx.site, 'src/content.config.mjs'), CONTENT_CONFIG);
  fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
  // the site's own zod, found the way a real site finds it
  // (only that package is linked: whatever the server writes into the site's node_modules must not reach the repo's)
  fs.mkdirSync(path.join(fx.site, 'node_modules'));
  fs.symlinkSync(path.join(REPO_MODULES, 'astro'), path.join(fx.site, 'node_modules/astro'));
  fs.mkdirSync(path.join(fx.site, '.git/info'), { recursive: true });
  fs.appendFileSync(path.join(fx.site, '.git/info/exclude'), 'node_modules\n');
  return fx;
}

describe('Astro schema', () => {
  let fx, srv, ed;
  before(async () => {
    fx = siteWithAstroSchema();
    srv = await startServer(fx, { overrides: { collections: [] }, core: await loadCore() });
    ed = await as(srv, 'editor');
  });
  after(() => srv.close());

  test('GET collections/:c/schema: dropdowns, every section type, the image helper', async () => {
    const r = await ed.get('/collections/pages/schema');
    assert.equal(r.status, 200);
    const f = r.json.entry.fields;
    assert.deepEqual(Object.keys(f), ['title', 'uri', 'cover', 'sections']);
    assert.equal(f.cover.type, 'image');
    assert.deepEqual(Object.keys(f.sections.item.values), ['hero', 'faq'], 'a page with only a hero can still add an FAQ');
    const tone = f.sections.item.values.hero.fields.tone;
    assert.deepEqual([tone.type, tone.options.map((o) => o.value), tone.default], ['select', ['light', 'dark'], 'light']);
    assert.equal((await ed.get('/collections/posts/schema')).json.entry, null, 'a collection the config does not name has none');
  });

  test('an inserted section is saved without what zod fills in (a default, an empty optional)', async () => {
    const e = await ed.get('/collections/pages/entries/about');
    const hero = { discriminant: 'hero', value: { heading: 'Fresh', lead: '', tone: 'light', button: { text: 'Go', href: '/go/', external: false } } };
    const r = await ed.put('/collections/pages/entries/about', { version: e.json.version, changes: [{ op: 'insert', path: 'sections', index: 1, value: hero }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const saved = JSON.parse(readFile(fx, 'src/content/pages/about.json'));
    assert.deepEqual(saved.sections[1], { discriminant: 'hero', value: { heading: 'Fresh', button: { text: 'Go', href: '/go/' } } });
  });

  test('markstage-server validate runs the real schema on the files', async () => {
    const lines = [];
    assert.equal(await validateCommand(srv.app, ['pages'], (l) => lines.push(l)), 0, lines.join('\n'));
    assert.equal(lines.at(-1), '1 entry checked, all fine.');

    writeFile(fx, 'src/content/pages/broken.json', JSON.stringify({ title: 'Broken', uri: '/broken/', sections: [{ discriminant: 'hero', value: { heading: 'x', tone: 'green' } }, { discriminant: 'gallery', value: {} }] }));
    srv.app.store.write(srv.app.store.collection('pages'), 'broken', readFile(fx, 'src/content/pages/broken.json'));
    const { results, left } = checkEntries(srv.app);
    assert.deepEqual(left, ['posts']);
    const bad = results.filter((x) => !x.ok);
    assert.deepEqual(bad.map((x) => `${x.collection}/${x.id}`), ['pages/broken']);
    assert.ok(bad[0].issues.some((i) => i.path === 'sections.0.value.tone'), JSON.stringify(bad[0].issues));

    const out = [];
    assert.equal(await validateCommand(srv.app, ['pages/broken'], (l) => out.push(l)), 1);
    assert.equal(out[0], 'pages/broken');
    assert.match(out.join('\n'), /sections\.0\.value\.tone: /);
    assert.equal(await validateCommand(srv.app, ['pages/about'], () => {}), 0);
    await assert.rejects(async () => validateCommand(srv.app, ['nope'], () => {}), /not a collection of this site/);
    const json = [];
    await validateCommand(srv.app, ['--json'], (l) => json.push(l));
    assert.equal(JSON.parse(json[0]).refused, 1);
  });
});

describe('schema.astro misuse', () => {
  test('naming both keystatic and astro, or a file that is not there, is refused at start', async () => {
    const fx = siteWithAstroSchema();
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG.replace('{ astro: true }', "{ astro: true, keystatic: './k.mjs' }"));
    await assert.rejects(startServer(fx, { overrides: { collections: [] } }), /name keystatic or astro, not both/);
    const gone = siteWithAstroSchema();
    fs.writeFileSync(path.join(gone.site, 'markstage.config.mjs'), SITE_CONFIG.replace('astro: true', "astro: './src/nothing.ts'"));
    await assert.rejects(startServer(gone, { overrides: { collections: [] } }), /schema\.astro: \.\/src\/nothing\.ts is not a file in the site repo/);
  });

  test('labels that are not { field: { value: label } } are refused at start', async () => {
    const fx = siteWithAstroSchema();
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG.replace('{ astro: true }', "{ astro: true, labels: { tone: ['Light'] } }"));
    await assert.rejects(startServer(fx, { overrides: { collections: [] } }), /schema\.labels must name each field/);
  });
});

describe('schema.labels', () => {
  test('a choice shows the site’s labels, and its value as words where the site gives none', async () => {
    const fx = siteWithAstroSchema();
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG.replace('{ astro: true }', "{ astro: true, labels: { tone: { dark: 'Dark background' } } }"));
    const srv = await startServer(fx, { overrides: { collections: [] }, core: await loadCore() });
    try {
      const ed = await as(srv, 'editor');
      const tone = (await ed.get('/collections/pages/schema')).json.entry.fields.sections.item.values.hero.fields.tone;
      assert.deepEqual(tone.options, [
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark background' },
      ]);
    } finally {
      srv.close();
    }
  });
});
