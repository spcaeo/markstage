// A real run where one entry cannot be written and one picture cannot be fetched (#37): no old address is sent to
// either of them (no redirect, no id link), the others are written, the report says so in plain words, and a second
// run after the cause is gone writes what was missing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { HttpError } from '../src/util.mjs';
import { as, makePng, readFile } from './helpers.mjs';
import { SITE_CONFIG, form, importServer } from './site-import.mjs';
import { startWebSite } from './web-site.mjs';

const CONFIG = SITE_CONFIG.replace("url: '/blog/{id}/'", "fields: { slug: 'slug' }, url: ({ id, data }) => `/blog/${data.slug ?? id}/`");

describe('a run where an entry and a picture do not come in (#37)', () => {
  let fx, srv, site, ed, wxr;
  const routes = {};
  const run = async () => {
    const f = form({ source: 'wordpress', mapping: { types: { post: 'posts' } } }, { name: 'example.xml', type: 'text/xml', data: wxr });
    const p = await ed.post('/import/site', f.body, { headers: f.headers });
    assert.equal(p.status, 201, p.text);
    const r = await ed.post(`/import/${p.json.run.id}/run`, {});
    assert.equal(r.status, 202, r.text);
    await srv.app.jobs.idle();
    return { plan: p.json.plan, done: (await ed.get(`/import/${p.json.run.id}`)).json };
  };
  const post = (id, slug, body) => `	<item>
		<title><![CDATA[Post ${slug}]]></title>
		<link>${site.base}/${slug}/</link>
		<pubDate>Mon, 06 May 2024 10:00:00 +0000</pubDate>
		<dc:creator><![CDATA[alice]]></dc:creator>
		<guid isPermaLink="false">${site.base}/?p=${id}</guid>
		<content:encoded><![CDATA[${body}]]></content:encoded>
		<excerpt:encoded><![CDATA[]]></excerpt:encoded>
		<wp:post_id>${id}</wp:post_id>
		<wp:post_date_gmt><![CDATA[2024-05-06 10:00:00]]></wp:post_date_gmt>
		<wp:post_name><![CDATA[${slug}]]></wp:post_name>
		<wp:status><![CDATA[publish]]></wp:status>
		<wp:post_parent>0</wp:post_parent>
		<wp:post_type><![CDATA[post]]></wp:post_type>
	</item>`;

  before(async () => {
    site = await startWebSite(routes);
    ({ fx, srv } = await importServer({ config: CONFIG, outbound: site.outbound }));
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
    const img = `${site.base}/wp-content/uploads/2024/05/gone.png`;
    wxr = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
	<title>Example Co</title>
	<link>${site.base}</link>
	<wp:wxr_version>1.2</wp:wxr_version>
	<wp:base_site_url>${site.base}</wp:base_site_url>
	<wp:base_blog_url>${site.base}</wp:base_blog_url>
	<wp:author><wp:author_id>1</wp:author_id><wp:author_login><![CDATA[alice]]></wp:author_login><wp:author_email><![CDATA[alice@example.com]]></wp:author_email><wp:author_display_name><![CDATA[Alice Example]]></wp:author_display_name></wp:author>
	<item>
		<title><![CDATA[gone]]></title>
		<link>${site.base}/good-one/gone/</link>
		<dc:creator><![CDATA[alice]]></dc:creator>
		<guid isPermaLink="false">${img}</guid>
		<content:encoded><![CDATA[]]></content:encoded>
		<excerpt:encoded><![CDATA[]]></excerpt:encoded>
		<wp:post_id>51</wp:post_id>
		<wp:post_date_gmt><![CDATA[2024-05-06 09:00:00]]></wp:post_date_gmt>
		<wp:post_name><![CDATA[gone]]></wp:post_name>
		<wp:status><![CDATA[inherit]]></wp:status>
		<wp:post_parent>31</wp:post_parent>
		<wp:post_type><![CDATA[attachment]]></wp:post_type>
		<wp:attachment_url><![CDATA[${img}]]></wp:attachment_url>
	</item>
${post(31, 'good-one', `<p>A picture: <img src="${img}" alt="Gone"/> and a link to <a href="${site.base}/?p=32">the one that fails</a>.</p>`)}
${post(32, 'bad-one', '<p>Text.</p>')}
${post(33, 'other-one', '<p>Text.</p>')}
</channel>
</rss>
`;
  });
  after(async () => {
    await srv?.close();
    await site?.close();
  });

  test('a failed write and a missing picture get no redirect and no id link; the rest is written; the report says so; a second run adds them', async () => {
    // the cause: the write of bad-one fails (the picture is simply not on the old site yet)
    const write = srv.app.store.write;
    srv.app.store.write = (c, id, text) => {
      if (id === 'bad-one') throw new HttpError(409, 'id-taken', 'Another entry already has this address.');
      return write(c, id, text);
    };
    const first = await run();
    srv.app.store.write = write;
    assert.equal(first.done.run.status, 'done', JSON.stringify(first.done.run));
    // the dry run planned all of it; the run could not
    assert.equal(first.plan.redirects.some((r) => r.from === '/bad-one/'), true);
    const res = first.done.result;
    const byId = Object.fromEntries(res.entries.map((e) => [e.sourceId, e]));
    assert.equal(byId['post-32'].action, 'skip');
    assert.match(byId['post-32'].problem, /already has this address/);
    assert.equal(byId['post-31'].action, 'create');
    assert.equal(byId['post-33'].action, 'create');
    assert.equal(fs.existsSync(path.join(fx.site, 'src/content/blog/bad-one.md')), false);
    assert.equal(fs.existsSync(path.join(fx.site, 'src/content/blog/good-one.md')), true);
    assert.equal(fs.existsSync(path.join(fx.site, 'src/content/blog/other-one.md')), true);

    const redirects = () => JSON.parse(readFile(fx, 'src/data/redirects.json'));
    const ids = () => JSON.parse(readFile(fx, `markstage/import/${first.plan.source}.json`)).ids;
    assert.deepEqual(redirects(), { '/good-one/': '/blog/good-one/', '/other-one/': '/blog/other-one/' });
    assert.deepEqual(ids().p, { 31: '/blog/good-one/', 33: '/blog/other-one/' }, 'no id link for the entry that was not written');
    assert.deepEqual(ids().attachment_id ?? {}, {}, 'none for the picture that was not fetched');
    assert.equal(res.redirects.paths, 2);
    assert.equal(res.redirects.ids, 2);

    // the report, in plain words
    const say = res.review.filter((r) => r.kind === 'redirect' && r.entry?.sourceId === 'post-32');
    assert.equal(say.length, 1, JSON.stringify(res.review));
    assert.match(say[0].text, /was not written/);
    assert.match(say[0].text, /old address/);
    assert.ok(res.review.some((r) => r.kind === 'media' && /gone\.png/.test(r.text) && /old address/.test(r.text)), JSON.stringify(res.review));

    // the cause is gone: the picture is on the old site now, and the write works
    routes['/wp-content/uploads/2024/05/gone.png'] = { type: 'image/png', body: makePng(Buffer.from('gone')) };
    const second = await run();
    assert.equal(second.done.run.status, 'done', JSON.stringify(second.done.run));
    const real = Object.fromEntries((await ed.get('/collections/posts/entries?perPage=100')).json.items.map((e) => [e.id, e.url]));
    assert.equal(real['bad-one'], '/blog/bad-one/');
    const now = redirects();
    assert.equal(now['/bad-one/'], real['bad-one']);
    assert.equal(now['/good-one/'], real['good-one']);
    assert.match(now['/wp-content/uploads/2024/05/gone.png'], /^\/uploads\//);
    assert.match(now['/good-one/gone/'], /^\/uploads\//);
    assert.deepEqual(Object.keys(ids().p).sort(), ['31', '32', '33']);
    assert.equal(ids().p[32], real['bad-one']);
    assert.match(ids().attachment_id[51], /^\/uploads\//);
  });
});
