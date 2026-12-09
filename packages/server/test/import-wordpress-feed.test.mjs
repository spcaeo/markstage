// The WordPress import and the site's feed (docs/IMPORT.md "The moved addresses", docs/HEAD-KIT.md "Feeds"): the old
// /feed/ goes to the site's own /rss.xml (the head kit's automatic feed of its dated posts); a site that makes no feed
// hears it in the review list instead, and /feed/ is not sent anywhere.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { as } from './helpers.mjs';
import { SITE_CONFIG, fixture, form, importServer, oldFiles } from './site-import.mjs';
import { startWebSite } from './web-site.mjs';

// the import's site with the head kit on and its posts dated (they name their date field)
const CONFIG = SITE_CONFIG.replace("url: '/blog/{id}/',", "url: '/blog/{id}/', fields: { date: 'date' },").replace('  redirects:', "  siteName: 'Example Co',\n  head: { file: 'src/site/head.json' },\n  redirects:");

describe('the site import: WordPress’s /feed/', () => {
  let fx, srv, site, ed, wxr;
  const plan = async () => {
    const f = form({ source: 'wordpress' }, { name: 'example.WordPress.2024-05-10.xml', type: 'text/xml', data: wxr });
    const r = await ed.post('/import/site', f.body, { headers: f.headers });
    assert.equal(r.status, 201, r.text);
    return r.json.plan;
  };

  before(async () => {
    assert.notEqual(CONFIG, SITE_CONFIG);
    site = await startWebSite(oldFiles());
    ({ fx, srv } = await importServer({ outbound: site.outbound, config: CONFIG }));
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
    wxr = fixture('wordpress.xml', site.base);
  });
  after(async () => {
    await srv?.close();
    await site?.close();
  });

  test('with nothing set the site has the automatic /rss.xml: /feed/ goes there', async () => {
    const p = await plan();
    assert.equal(p.redirects.find((x) => x.from === '/feed/')?.to, '/rss.xml');
    assert.equal(p.review.some((x) => x.kind === 'feed'), false);
  });

  test('a site’s own feed is the address; with feeds off, the review list says /feed/ has nowhere to go', async () => {
    const file = path.join(fx.site, 'src/site/head.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ feeds: [{ id: 'blog', title: 'Blog', path: '/blog/rss.xml', collections: ['posts'] }] }));
    assert.equal((await plan()).redirects.find((x) => x.from === '/feed/')?.to, '/blog/rss.xml');
    fs.writeFileSync(file, JSON.stringify({ feeds: false }));
    const p = await plan();
    assert.equal(p.redirects.some((x) => x.from === '/feed/'), false);
    assert.match(p.review.find((x) => x.kind === 'feed')?.text ?? '', /\/feed\/, has nowhere to go: this site makes no RSS feed/);
  });
});
