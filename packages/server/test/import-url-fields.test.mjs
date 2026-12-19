// The import's addresses (issue #37): a collection whose address is made from a field (here the topic, mapped from a
// WordPress custom field) must get its old-address redirects and its id links at the address the entry really has
// once written, the same in the dry run and the real run, and never to an address no entry has.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadCore } from '../src/content/converter.mjs';
import { as, readFile, startServer } from './helpers.mjs';
import { SITE_CONFIG, form, importSite } from './site-import.mjs';

// posts live under their topic: /insights/<slug>/ for the topic "insights", else /blog/<slug>/
const URL_BY_TOPIC = "url: ({ id, data }) => `${data.topic === 'insights' ? '/insights/' : '/blog/'}${data.slug ?? id}/`";
const CONFIG = SITE_CONFIG.replace("url: '/blog/{id}/'", `fields: { slug: 'slug' }, ${URL_BY_TOPIC}`);

const post = (id, slug, title, { topic, body = '<p>Text.</p>', status = 'publish', flag } = {}) => `	<item>
		<title><![CDATA[${title}]]></title>
		<link>https://old.example.com/${slug}/</link>
		<pubDate>Mon, 06 May 2024 10:00:00 +0000</pubDate>
		<dc:creator><![CDATA[alice]]></dc:creator>
		<guid isPermaLink="false">https://old.example.com/?p=${id}</guid>
		<content:encoded><![CDATA[${body}]]></content:encoded>
		<excerpt:encoded><![CDATA[]]></excerpt:encoded>
		<wp:post_id>${id}</wp:post_id>
		<wp:post_date_gmt><![CDATA[2024-05-06 10:00:00]]></wp:post_date_gmt>
		<wp:post_name><![CDATA[${slug}]]></wp:post_name>
		<wp:status><![CDATA[${status}]]></wp:status>
		<wp:post_parent>0</wp:post_parent>
		<wp:post_type><![CDATA[post]]></wp:post_type>
${topic ? `		<wp:postmeta><wp:meta_key><![CDATA[audit_topic]]></wp:meta_key><wp:meta_value><![CDATA[${topic}]]></wp:meta_value></wp:postmeta>\n` : ''}${flag ? `		<wp:postmeta><wp:meta_key><![CDATA[audit_flag]]></wp:meta_key><wp:meta_value><![CDATA[${flag}]]></wp:meta_value></wp:postmeta>\n` : ''}	</item>`;

const WXR = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
	<title>Example Audit Co</title>
	<link>https://old.example.com</link>
	<wp:wxr_version>1.2</wp:wxr_version>
	<wp:base_site_url>https://old.example.com</wp:base_site_url>
	<wp:base_blog_url>https://old.example.com</wp:base_blog_url>
	<wp:author><wp:author_id>1</wp:author_id><wp:author_login><![CDATA[alice]]></wp:author_login><wp:author_email><![CDATA[alice@example.com]]></wp:author_email><wp:author_display_name><![CDATA[Alice Example]]></wp:author_display_name></wp:author>
${post(21, 'audit-import-table', 'Audit import table', { topic: 'insights', body: '<p>See the <a href="https://old.example.com/second-audit/">second audit</a>, <a href="https://old.example.com/?p=23">the plain one</a>, <a href="https://old.example.com/?p=24">the one left out</a>.</p>' })}
${post(22, 'second-audit', 'Second audit', { topic: 'insights' })}
${post(23, 'plain-audit', 'Plain audit')}
${post(24, 'private-audit', 'Left out', { topic: 'insights', flag: 'true' })}
</channel>
</rss>
`;

// audit_flag goes to `draft`, a key an import may not set: the plan leaves that post out
const MAPPING = { types: { post: 'posts' }, fields: { posts: { 'meta.audit_topic': 'topic', 'meta.audit_flag': 'draft' } } };
const urls = async (ed) => Object.fromEntries((await ed.get('/collections/posts/entries?perPage=100')).json.items.map((e) => [e.id, e.url]));

describe('the import works out an entry’s address from the entry as it will be written (#37)', () => {
  let fx, srv, ed, plan, done;

  before(async () => {
    fx = importSite({ config: CONFIG });
    // an entry already holds the id of the first post, so it comes in as audit-import-table-2
    fs.writeFileSync(path.join(fx.site, 'src/content/blog/audit-import-table.md'), '---\ntitle: Taken\nslug: audit-import-table\ndraft: true\nauthor: alice\ndate: 2024-01-01\n---\n\nText.\n');
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A taken id');
    srv = await startServer(fx, { core: await loadCore(), overrides: { collections: [], authors: {} } });
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
    const f = form({ source: 'wordpress', mapping: MAPPING }, { name: 'example.xml', type: 'text/xml', data: WXR });
    const p = await ed.post('/import/site', f.body, { headers: f.headers });
    assert.equal(p.status, 201, p.text);
    plan = p.json.plan;
    const r = await ed.post(`/import/${p.json.run.id}/run`, {});
    assert.equal(r.status, 202, r.text);
    await srv.app.jobs.idle();
    done = (await ed.get(`/import/${p.json.run.id}`)).json;
  });
  after(() => srv?.close());

  test('the plan sends each old address to the address the entry gets from its mapped topic', () => {
    const from = Object.fromEntries(plan.redirects.map((x) => [x.from, x.to]));
    assert.equal(from['/second-audit/'], '/insights/second-audit/');
    assert.equal(from['/plain-audit/'], '/blog/plain-audit/', 'no topic: the site’s own fallback');
    assert.equal(from['/audit-import-table/'], '/insights/audit-import-table-2/', 'the taken id is in the address too');
    assert.equal(plan.items.find((i) => i.sourceId === 'post-21').url, '/insights/audit-import-table-2/');
  });

  test('the plan’s id links and the links inside the texts use those addresses', () => {
    assert.equal(plan.redirects.length, 3);
    assert.equal(plan.counts.ids, 3);
    const ids = fs.existsSync(path.join(fx.site, 'markstage/import', `${plan.source}.json`)) ? JSON.parse(readFile(fx, `markstage/import/${plan.source}.json`)).ids : null;
    assert.deepEqual(ids?.p, { 21: '/insights/audit-import-table-2/', 22: '/insights/second-audit/', 23: '/blog/plain-audit/' });
    const text = readFile(fx, 'src/content/blog/audit-import-table-2.md');
    assert.match(text, /\]\(\/insights\/second-audit\/\)/);
    assert.match(text, /\]\(\/blog\/plain-audit\/\)/);
  });

  test('the redirects written are the addresses the server reports for the written entries', async () => {
    assert.equal(done.run.status, 'done', JSON.stringify(done.result ?? done.run));
    const real = await urls(ed);
    const written = JSON.parse(readFile(fx, 'src/data/redirects.json'));
    assert.deepEqual(written, { '/audit-import-table/': real['audit-import-table-2'], '/second-audit/': real['second-audit'], '/plain-audit/': real['plain-audit'] });
    assert.equal(real['audit-import-table-2'], '/insights/audit-import-table-2/');
  });

  test('the dry run and the real run give the same redirects and the same id links', () => {
    const run = done.result;
    assert.deepEqual(run.redirects.paths, plan.redirects.length);
    assert.deepEqual(plan.redirects.map((r) => r.to).sort(), Object.values(JSON.parse(readFile(fx, 'src/data/redirects.json'))).sort());
    assert.equal(run.redirects.ids, plan.counts.ids);
  });

  test('an address that goes nowhere is never written: an entry left out gets no redirect, its links keep the old address, and the plan says so', () => {
    assert.equal(plan.items.find((i) => i.sourceId === 'post-24').action, 'skip');
    const from = Object.fromEntries(plan.redirects.map((x) => [x.from, x.to]));
    assert.equal(from['/private-audit/'], undefined);
    assert.equal(plan.counts.ids, 3, 'no id link for the entry left out');
    const text = readFile(fx, 'src/content/blog/audit-import-table-2.md');
    assert.match(text, /\]\(https:\/\/old\.example\.com\/\?p=24\)/);
    assert.ok(plan.review.some((r) => r.kind === 'link' && r.entry === 'post-21' && /p=24|private-audit/.test(r.text)), JSON.stringify(plan.review));
  });
});

describe('the same for an address made from the date, and for a second run (#37)', () => {
  let fx, srv, ed;
  // posts live under the year they were published: /2024/<slug>/
  const DATED = SITE_CONFIG.replace("url: '/blog/{id}/'", "fields: { slug: 'slug' }, url: ({ id, data }) => `/${String(data.date ?? 'none').slice(0, 4)}/${data.slug ?? id}/`");
  const run = async (data) => {
    const f = form({ source: 'wordpress', mapping: { types: { post: 'posts' } } }, { name: 'example.xml', type: 'text/xml', data });
    const p = await ed.post('/import/site', f.body, { headers: f.headers });
    assert.equal(p.status, 201, p.text);
    const r = await ed.post(`/import/${p.json.run.id}/run`, {});
    assert.equal(r.status, 202, r.text);
    await srv.app.jobs.idle();
    return { plan: p.json.plan, done: (await ed.get(`/import/${p.json.run.id}`)).json };
  };

  before(async () => {
    fx = importSite({ config: DATED });
    srv = await startServer(fx, { core: await loadCore(), overrides: { collections: [], authors: {} } });
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
  });
  after(() => srv?.close());

  test('the plan and the run send an old address to /<year>/<id>/, and a second run changes nothing', async () => {
    const first = await run(WXR);
    assert.equal(first.done.run.status, 'done', JSON.stringify(first.done.result ?? first.done.run));
    const from = Object.fromEntries(first.plan.redirects.map((x) => [x.from, x.to]));
    assert.equal(from['/second-audit/'], '/2024/second-audit/');
    const real = await urls(ed);
    assert.deepEqual(JSON.parse(readFile(fx, 'src/data/redirects.json')), Object.fromEntries(first.plan.redirects.map((r) => [r.from, r.to])));
    for (const r of first.plan.redirects) assert.ok(Object.values(real).includes(r.to), `${r.from} goes to ${r.to}, which no entry has: ${JSON.stringify(real)}`);
    const head = fx.git('rev-parse', 'HEAD').trim();
    const again = await run(WXR);
    assert.deepEqual(again.plan.redirects, first.plan.redirects, 'a second plan gives the same moved addresses');
    assert.equal(again.done.result.counts.entries.create ?? 0, 0);
    assert.equal(fx.git('rev-parse', 'HEAD').trim(), head, 'and writes nothing');
  });
});
