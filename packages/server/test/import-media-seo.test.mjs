// The WordPress import keeps what a migration needs of the old media and the SEO fields (docs/IMPORT.md): a picture keeps
// its upload folder (`media: {keepPaths: true}`) and a file the library already has, byte for byte, is used and not stored
// again; Rank Math's robots and focus keywords (and Yoast's focus keyword) come over, and any other post meta with
// `meta.<key>`. A PHP-serialized meta value (Rank Math's robots) is read as the list it holds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { phpValue } from '../src/import/convert/php.mjs';
import { keptFolder } from '../src/import/site/plan.mjs';
import { indexExistingFiles } from '../src/media/index-files.mjs';
import { as, makePng, readFile } from './helpers.mjs';
import { fixture, form, importServer, oldFiles } from './site-import.mjs';
import { startWebSite } from './web-site.mjs';

const meta = (k, v) => `<wp:postmeta><wp:meta_key><![CDATA[${k}]]></wp:meta_key><wp:meta_value><![CDATA[${v}]]></wp:meta_value></wp:postmeta>`;

describe('reading PHP-serialized meta and an upload\'s folder', () => {
  test('lists, texts, numbers, flags and nothing that would run', () => {
    assert.deepEqual(phpValue('a:2:{i:0;s:7:"noindex";i:1;s:6:"follow";}'), ['noindex', 'follow']);
    assert.deepEqual(phpValue('a:2:{s:1:"a";i:1;s:1:"b";a:1:{i:0;b:1;}}'), { a: 1, b: [true] });
    assert.equal(phpValue('s:4:"café";'), undefined, 'a byte length that does not match is not read');
    assert.equal(phpValue('s:5:"café";'), 'café');
    assert.equal(phpValue('i:42;'), 42);
    assert.equal(phpValue('N;'), null);
    for (const bad of ['plain text', 'O:8:"stdClass":0:{}', 'a:1:{i:0;O:1:"X":0:{}}', 'a:99999:{}', 'a:1:{i:0;s:3:"abc"', 'i:1;extra']) assert.equal(phpValue(bad), undefined, bad);
    assert.deepEqual(phpValue('a:1:{s:9:"__proto__";i:1;}'), {}, 'a __proto__ key is left out');
  });

  test('the year and month folder of a WordPress or Ghost upload', () => {
    assert.equal(keptFolder('https://old.example.com/wp-content/uploads/2024/05/truck.jpg'), '2024/05');
    assert.equal(keptFolder('https://old.example.com/wp-content/uploads/sites/3/2023/11/x.png'), '2023/11');
    assert.equal(keptFolder('https://blog.example.com/content/images/2022/01/y.png'), '2022/01');
    assert.equal(keptFolder('https://old.example.com/wp-content/uploads/2024/13/x.jpg'), null);
    assert.equal(keptFolder('https://old.example.com/wp-content/uploads/logo.png'), null);
    assert.equal(keptFolder('not an address'), null);
  });
});

describe('the WordPress import: media folders kept, files not stored twice, Rank Math robots and focus keywords, other meta', () => {
  let site;
  before(async () => {
    site = await startWebSite(oldFiles());
  });
  after(async () => site?.close());

  const wxrWith = () => {
    const base = site.base;
    const item = `<item><title><![CDATA[Landing]]></title><link>${base}/landing/</link><dc:creator><![CDATA[alice]]></dc:creator><content:encoded><![CDATA[<p>Hi.</p><p><img class="wp-image-41" src="${base}/wp-content/uploads/2024/05/truck.jpg" alt="Our truck"><img src="${base}/wp-content/uploads/2024/05/box.png" alt="A box"></p>]]></content:encoded><excerpt:encoded><![CDATA[]]></excerpt:encoded><wp:post_id>95</wp:post_id><wp:post_date_gmt><![CDATA[2026-03-02 10:00:00]]></wp:post_date_gmt><wp:post_name><![CDATA[landing]]></wp:post_name><wp:status><![CDATA[publish]]></wp:status><wp:post_parent>0</wp:post_parent><wp:post_type><![CDATA[page]]></wp:post_type>${meta('rank_math_robots', 'a:2:{i:0;s:7:"noindex";i:1;s:6:"follow";}')}${meta('rank_math_focus_keyword', 'data migration, moving')}${meta('rank_math_title', '%title% | Example')}${meta('subtitle', 'Moves, made simple')}${meta('_edit_lock', '1:2')}</item>`;
    return fixture('wordpress.xml', base).replace('</channel>', `${item}\n</channel>`);
  };
  const MAP = { types: { post: 'posts', page: 'pages' }, fields: { pages: { seoRobots: 'seo.robots', focusKeywords: 'seo.keyphrase', 'meta.subtitle': 'subtitle' } } };
  const plan = async (ed, mapping) => {
    const f = form({ source: 'wordpress', mapping }, { name: 'site.xml', data: wxrWith() });
    return ed.post('/import/site', f.body, { headers: f.headers });
  };

  test('Rank Math robots and focus keywords, and any other meta, go to the keys the mapping gives; otherwise the plan says what was not kept', async () => {
    const { fx, srv } = await importServer({ outbound: site.outbound });
    try {
      const ed = await as(srv, 'editor', { authorSlug: 'alice' });
      const p = await plan(ed, MAP);
      assert.equal(p.status, 201, p.text);
      assert.ok(p.json.plan.mapping.fields.pages['meta.subtitle'] === 'subtitle');
      assert.ok('meta.rank_math_robots' in p.json.plan.mapping.fields.pages, 'the meta of the entries is offered by name');
      assert.ok(!('meta._edit_lock' in p.json.plan.mapping.fields.pages), 'WordPress\'s own bookkeeping is not');
      const r = await ed.post(`/import/${p.json.run.id}/run`, {});
      assert.equal(r.status, 202, r.text);
      await srv.app.jobs.idle();
      const page = JSON.parse(readFile(fx, 'src/content/pages/landing.json'));
      assert.equal(page.seo.robots, 'noindex, follow');
      assert.deepEqual(page.seo.keyphrase, ['data migration', 'moving']);
      assert.equal(page.subtitle, 'Moves, made simple');
      assert.equal(page.seo.title, 'Landing | Example');
      // not mapped: said, once
      const q = await plan(ed, { types: MAP.types });
      assert.ok(q.json.plan.review.some((n) => n.kind === 'seo' && /a robots setting in the source/.test(n.text)), JSON.stringify(q.json.plan.review));
      assert.ok(q.json.plan.review.some((n) => n.kind === 'seo' && /a focus keyword in the source/.test(n.text)));
    } finally {
      await srv.close();
    }
  });

  test('keepPaths: a picture keeps its upload folder; without it, this month\'s', async () => {
    const { fx, srv } = await importServer({ outbound: site.outbound });
    try {
      const ed = await as(srv, 'editor', { authorSlug: 'alice' });
      const kept = await plan(ed, { ...MAP, media: { keepPaths: true } });
      assert.equal(kept.status, 201, kept.text);
      assert.deepEqual(kept.json.plan.mapping.keepPaths, true);
      // planned again with the mapping as the screen sends it back (keepPaths beside media), it stays
      const again = await ed.post(`/import/${kept.json.run.id}/replan`, { mapping: kept.json.plan.mapping });
      assert.equal(again.status, 201, again.text);
      assert.equal(again.json.plan.mapping.keepPaths, true);
      assert.match(again.json.plan.media.find((m) => /truck\.jpg/.test(m.url)).path, /\/2024\/05\/truck/);
      const truck = kept.json.plan.media.find((m) => /truck\.jpg/.test(m.url));
      assert.match(truck.path, /\/2024\/05\/truck\.\w+$/);
      const now = new Date();
      const plain = await plan(ed, MAP);
      assert.match(plain.json.plan.media.find((m) => /truck\.jpg/.test(m.url)).path, new RegExp(`/${now.getUTCFullYear()}/\\d\\d/truck\\.\\w+$`));
      assert.equal(plain.json.plan.mapping.keepPaths, false);
      const r = await ed.post(`/import/${again.json.run.id}/run`, {});
      assert.equal(r.status, 202, r.text);
      await srv.app.jobs.idle();
      const page = JSON.parse(readFile(fx, 'src/content/pages/landing.json'));
      assert.match(page.body, /!\[Our truck\]\(\/uploads\/2024\/05\/truck\.\w+\)/);
      assert.ok(fs.existsSync(path.join(fx.site, 'src/assets/uploads/2024/05')), 'the folder of the old site is made');
      assert.equal((await plan(ed, { ...MAP, media: { which: 'sometimes' } })).status, 422);
      assert.equal((await plan(ed, { ...MAP, media: { keepPaths: 'yes' } })).json.field, 'media.keepPaths');
    } finally {
      await srv.close();
    }
  });

  test('a file the library already holds, byte for byte (kept in another folder), is used and not stored again', async () => {
    const { fx, srv } = await importServer({ outbound: site.outbound });
    try {
      const ed = await as(srv, 'editor', { authorSlug: 'alice' });
      // the site already has its pictures (as `media index` lists them): box.png in a folder of its own
      const dir = path.join(fx.site, 'src/assets/uploads/legacy');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'box-old.png'), makePng(Buffer.from('box')));
      assert.equal(indexExistingFiles(srv.app, { usage: false }).added.length, 1);
      const had = srv.app.db.prepare('SELECT COUNT(*) AS n FROM media').get().n;
      const p = await plan(ed, { ...MAP, media: { keepPaths: true } });
      const r = await ed.post(`/import/${p.json.run.id}/run`, {});
      assert.equal(r.status, 202, r.text);
      await srv.app.jobs.idle();
      const run = (await ed.get(`/import/${p.json.run.id}`)).json;
      assert.equal(run.run.status, 'done', JSON.stringify(run));
      const page = JSON.parse(readFile(fx, 'src/content/pages/landing.json'));
      assert.match(page.body, /!\[A box\]\(\/uploads\/legacy\/box-old\.png\)/, 'the page points at the file the library had');
      assert.ok(!fs.existsSync(path.join(fx.site, 'src/assets/uploads/2024/05/box.png')), 'box.png was not stored again');
      assert.match(page.body, /\/uploads\/2024\/05\/truck\.\w+/, 'a picture the library did not have is stored in its old folder');
      const rows = srv.app.db.prepare('SELECT path FROM media ORDER BY path').all().map((x) => x.path);
      assert.equal(rows.filter((x) => /box/.test(x)).length, 1, rows.join());
      assert.ok(srv.app.db.prepare('SELECT COUNT(*) AS n FROM media').get().n > had, 'the other pictures came in');
      assert.match(srv.app.jobs.get(run.run.job).log, /already in the library as .*box-old\.png/);
    } finally {
      await srv.close();
    }
  });
});
