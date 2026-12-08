// The browser script for Markstage forms (packages/astro/src/forms.mjs) in a real browser, against a real server on
// 127.0.0.1: a page on the "site" host posts its form; the script fills the start time, the visit, the honeypot; checks
// what it can in the site's own words; shows the server's answer in place with accessible messages; sends a file; goes on
// to the thank-you page. The page is served by a tiny stand-in site that passes /markstage/forms/ on to Markstage, as the
// site's front server does. The browser opened here is closed in `after`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { fakeCodec, makeFixture } from '../test/helpers.mjs';
import { SAMPLES } from '../test/forms-files-support.mjs';
import { INBOX_ODOO_PORTS, pw, skip } from './support.mjs';

const [CMS_PORT, SITE_PORT] = INBOX_ODOO_PORTS;
const SITE = `127.0.0.1:${SITE_PORT}`;
const ORIGIN = `http://${SITE}`;
const SCRIPT = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../astro/src/forms.mjs'), 'utf8');
const CONFIG = `export default {
  siteName: 'Example Co',
  siteUrl: '${ORIGIN}',
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],
  forms: {
    contact: {
      label: 'Contact',
      fields: { name: { required: true, max: 100 }, email: { type: 'email', required: true }, phone: { type: 'tel', format: 'e164', countryField: 'country_code' }, country_code: { max: 2 }, comment: { type: 'textarea', required: true, min: 14 }, brief: { type: 'file', accept: ['pdf'] } },
      meta: { page: 'pageUrl', referrer: 'referrerURL', landing: 'landingURL', referringDomain: 'referrerDomain', utmSource: 'u_source', utmMedium: 'u_medium' },
      honeypot: 'hp_website', started: 'started', minSeconds: 1, perDay: 50, message: 'Thanks, we have your message.',
    },
    limited: { label: 'Limited', fields: { name: { required: true }, email: { type: 'email', required: true }, comment: { type: 'textarea', required: true, min: 14 } }, honeypot: 'hp_website', started: 'started', minSeconds: 1, perDay: 2, limitMessage: 'That is enough messages for one day.', message: 'Thanks, we have your message.' },
  },
};
`;
const FORM = `<form method="post" action="/markstage/forms/contact" enctype="multipart/form-data" data-markstage-form aria-label="Contact" id="f" {THANKS}>
  <label for="n">Name</label><input id="n" name="name" required data-error="Please tell us your name.">
  <label for="e">Email</label><input id="e" name="email" type="email" required data-error="That does not look like an email address.">
  <label for="p">Phone</label><input id="p" name="phone" type="tel">
  <input type="hidden" name="country_code" value="">
  <label for="c">Message</label><textarea id="c" name="comment" required></textarea>
  <label for="b">Brief</label><input id="b" name="brief" type="file">
  <button type="submit">Send</button>
</form>`;
const page = (body, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page</title></head><body>${body}<script type="module">import { initForms } from '/forms.mjs'; ${extra || 'initForms();'}</script></body></html>`;

describe('the browser script for Markstage forms', { skip }, () => {
  let fx, app, siteServer, browser, ctx, tab;
  const posted = [];
  const rows = () => app.db.prepare('SELECT * FROM form_messages ORDER BY rowid').all();
  const proxy = (req, res) => {
    const up = http.request({ host: '127.0.0.1', port: CMS_PORT, path: req.url, method: req.method, headers: { ...req.headers, host: SITE } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    posted.push(req.url);
    req.pipe(up);
  };
  const html = (body) => ({ type: 'text/html; charset=utf-8', body });
  const pages = {
    '/forms.mjs': { type: 'text/javascript', body: SCRIPT },
    '/contact/': html(page(FORM.replace('{THANKS}', ''))),
    '/limited/': html(page(FORM.replace('{THANKS}', '').replace('/forms/contact', '/forms/limited').replace('<input id="p" name="phone" type="tel">', '').replace('<input type="hidden" name="country_code" value="">', '').replace('<input id="b" name="brief" type="file">', ''))),
    '/shadow/': html(page(FORM.replace('{THANKS}', '').replace('<button', '<input name="action" value="a"><input name="reset" value="r"><input name="elements" value="e"><input name="querySelector" value="q"><input name="ownerDocument" value="o"><input name="dataset" value="d"><input type="checkbox" name="tag" value="one" checked><input type="checkbox" name="tag" value="two" checked><button'))),
    '/thanks/': html('<!doctype html><title>Thanks</title><h1>Thank you</h1>'),
    '/redirect/': html(page(FORM.replace('{THANKS}', 'data-ms-thanks="/thanks/"'))),
    '/custom/': html(page(FORM.replace('{THANKS}', '').replace('name="phone"', 'name="tel"').replace('name="country_code"', 'name="cc"'), `initForms({ beforeSend(body) { body.set('phone', '+44 20 7946 0958'); body.set('country_code', 'GB'); } });`)),
  };

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A form for the browser script');
    const config = loadConfig({ env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' }, overrides: { port: CMS_PORT, collections: [], siteHosts: [SITE], trustProxy: true } });
    app = await createMarkstage(config, { codec: fakeCodec });
    await app.listen(CMS_PORT, '127.0.0.1');
    app.backup.stop();
    siteServer = http.createServer((req, res) => {
      const u = new URL(req.url, ORIGIN);
      if (u.pathname.startsWith('/markstage/forms/')) return proxy(req, res);
      const p = pages[u.pathname];
      if (!p) return void res.writeHead(404).end('not found');
      res.writeHead(200, { 'Content-Type': p.type });
      res.end(p.body);
    });
    await new Promise((r) => siteServer.listen(SITE_PORT, '127.0.0.1', r));
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
    tab = await ctx.newPage();
    tab.on('pageerror', (e) => console.error('page error:', e.message));
  });
  after(async () => {
    await browser?.close();
    await new Promise((r) => siteServer?.close(r) ?? r());
    await app?.close();
  });

  const fill = async (over = {}) => {
    const v = { name: 'Jane Doe', email: 'jane@client.example', comment: 'We need our boards moved from Asana, about 40 projects.', ...over };
    for (const [k, id] of [['name', '#n'], ['email', '#e'], ['comment', '#c']]) await tab.fill(id, v[k]);
  };

  test('a good post: the start time, the visit and the honeypot are filled; the answer is shown in place in a live region; the form is cleared', async () => {
    await tab.goto(`${ORIGIN}/contact/?utm_source=news&utm_medium=email`);
    // the honeypot is made, hidden from people and screen readers, and left empty
    const trap = tab.locator('input[name="hp_website"]');
    assert.equal(await trap.count(), 1);
    assert.equal(await trap.evaluate((el) => el.closest('[aria-hidden="true"]') !== null && el.tabIndex === -1 && el.value === ''), true);
    await fill();
    await tab.waitForTimeout(1200); // the form asks for at least a second
    await tab.click('button[type=submit]');
    const status = tab.locator('[data-ms-status]');
    await status.filter({ hasText: 'Thanks, we have your message.' }).waitFor();
    assert.equal(await status.getAttribute('role'), 'status');
    assert.equal(await tab.inputValue('#n'), '', 'the form is cleared');
    const m = rows().at(-1);
    assert.equal(m.status, 'new');
    const meta = JSON.parse(m.meta);
    assert.equal(meta.page, `${ORIGIN}/contact/?utm_source=news&utm_medium=email`);
    assert.equal(meta.utmSource, 'news');
    assert.equal(meta.utmMedium, 'email');
    assert.equal(meta.landing, meta.page);
  });

  test('the site\'s own words before anything is sent: a field that fails is marked, described by its message, and focused; nothing is posted', async () => {
    await tab.goto(`${ORIGIN}/contact/`);
    const before = posted.length;
    await tab.fill('#e', 'not-an-email');
    await tab.click('button[type=submit]');
    const err = tab.locator('[data-ms-error="name"]');
    await err.filter({ hasText: 'Please tell us your name.' }).waitFor();
    assert.equal(await tab.getAttribute('#n', 'aria-invalid'), 'true');
    const describedby = await tab.getAttribute('#n', 'aria-describedby');
    assert.equal(await tab.locator(`#${describedby}`).textContent(), 'Please tell us your name.');
    assert.equal(await tab.evaluate(() => document.activeElement?.id), 'n', 'focus goes to the first problem');
    assert.equal(await tab.locator('[data-ms-error="email"]').textContent(), 'That does not look like an email address.');
    assert.equal(posted.length, before, 'nothing was sent');
    // typing the fix clears the mark
    await tab.fill('#n', 'Jane');
    await tab.waitForFunction(() => document.querySelector('[data-ms-error="name"]').textContent === '');
    assert.equal(await tab.getAttribute('#n', 'aria-invalid'), 'false');
  });

  test('the server\'s own words for a field: shown by the field, marked invalid and described, and focused', async () => {
    await tab.goto(`${ORIGIN}/contact/`);
    await fill({ comment: 'Too short.' });
    // the form is checked by the server: its message is 14 characters at least
    await tab.waitForTimeout(1200);
    await tab.click('button[type=submit]');
    await tab.locator('[data-ms-error="comment"]').filter({ hasText: 'too short' }).waitFor();
    assert.equal(await tab.getAttribute('#c', 'aria-invalid'), 'true');
    assert.equal(await tab.evaluate(() => document.activeElement?.id), 'c');
    const text = await tab.locator('[data-ms-error="comment"]').textContent();
    assert.match(text, /comment is too short \(at least 14 characters\)\./);
    assert.equal(await tab.locator('[data-ms-status]').textContent(), '', 'the summary says nothing the field did not already say');
  });

  test('a file: sent as multipart and kept; a phone number and country added by the site\'s own hook arrive checked (+44 and GB)', async () => {
    await tab.goto(`${ORIGIN}/custom/`);
    await fill();
    fs.mkdirSync(path.join(fx.run, 'up'), { recursive: true });
    const pdf = path.join(fx.run, 'up', 'brief.pdf');
    fs.writeFileSync(pdf, SAMPLES.pdf());
    await tab.setInputFiles('#b', pdf);
    await tab.waitForTimeout(1200);
    await tab.click('button[type=submit]');
    await tab.locator('[data-ms-status]').filter({ hasText: 'Thanks' }).waitFor();
    const m = rows().at(-1);
    const f = JSON.parse(m.fields);
    assert.match(f.brief, /^brief\.pdf \(PDF,/);
    assert.deepEqual([f.phone, f.country_code], ['+442079460958', 'GB']);
    assert.equal(app.forms.files.list(m.id).length, 1);
  });

  test('after a stored message the page goes on to the thank-you page (data-ms-thanks)', async () => {
    await tab.goto(`${ORIGIN}/redirect/`);
    await fill({ email: 'redirect@client.example' });
    await tab.waitForTimeout(1200);
    await Promise.all([tab.waitForURL(`${ORIGIN}/thanks/`), tab.click('button[type=submit]')]);
    assert.equal(await tab.locator('h1').textContent(), 'Thank you');
  });

  test('a limit in the server\'s words, and a lost connection in plain words: what was typed stays', async () => {
    // the limited form allows two a day from one address: two go, the third is refused in the server's own words
    for (let i = 0; i < 3; i++) {
      await tab.goto(`${ORIGIN}/limited/`);
      await fill({ email: `more${i}@client.example` });
      await tab.waitForTimeout(1100);
      await tab.click('button[type=submit]');
      if (i < 2) await tab.locator('[data-ms-status]').filter({ hasText: 'Thanks' }).waitFor();
    }
    const status = tab.locator('[data-ms-status]');
    await status.filter({ hasText: 'That is enough messages for one day.' }).waitFor();
    assert.equal(await status.getAttribute('role'), 'alert');
    assert.equal(await tab.inputValue('#n'), 'Jane Doe', 'what was typed stays');
    // the network goes
    await tab.route('**/markstage/forms/**', (r) => r.abort());
    await tab.click('button[type=submit]');
    await status.filter({ hasText: 'could not be sent' }).waitFor();
    assert.equal(await status.getAttribute('role'), 'alert');
    assert.equal(await tab.inputValue('#c'), 'We need our boards moved from Asana, about 40 projects.');
    assert.equal(await tab.locator('button[type=submit]').isDisabled(), false, 'the button is usable again');
    await tab.unroute('**/markstage/forms/**');
  });

  test('a bot that fills the hidden field is kept as spam, and the page shows the same answer it would show a person', async () => {
    await tab.goto(`${ORIGIN}/contact/`);
    await fill({ email: 'bot@spam.example' });
    await tab.evaluate(() => {
      document.querySelector('input[name="hp_website"]').value = 'http://spam.example';
    });
    await tab.waitForTimeout(1200);
    await tab.click('button[type=submit]');
    await tab.locator('[data-ms-status]').filter({ hasText: 'Thanks, we have your message.' }).waitFor();
    const m = rows().at(-1);
    assert.deepEqual([m.email, m.status, m.spam], ['bot@spam.example', 'spam', 'honeypot']);
  });
  test('threat: fields called action, reset, elements, querySelector, ownerDocument or dataset do not break the form (they shadow the form\'s own properties); a name sent twice is sent twice', async () => {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const bodies = [];
    await page.route('**/markstage/forms/contact', async (r) => {
      bodies.push(r.request().postData() ?? '');
      await r.fulfill({ json: { status: 200, message: 'Thanks, we have your message.' } });
    });
    await page.goto(`${ORIGIN}/shadow/`);
    await page.fill('#n', 'Jane');
    await page.fill('#e', 'jane@client.example');
    await page.fill('#c', 'We need our boards moved from Asana, about 40 projects.');
    await page.click('button[type=submit]');
    await page.locator('[data-ms-status]').filter({ hasText: 'Thanks' }).waitFor();
    assert.deepEqual(errors, []);
    assert.equal(bodies.length, 1, 'the post went to the address in the form\'s action attribute');
    const body = new URLSearchParams(bodies[0]);
    assert.deepEqual(body.getAll('tag'), ['one', 'two'], 'a name sent twice stays twice');
    assert.deepEqual([body.get('action'), body.get('reset'), body.get('elements')], ['a', 'r', 'e']);
    assert.equal(await page.inputValue('#n'), '', 'the form was reset');
    await page.close();
  });

  test('threat: only utm_* parameters of the page, the landing page and the referrer are sent: not a token, an email address or a #part', async () => {
    const page = await ctx.newPage();
    const bodies = [];
    await page.route('**/markstage/forms/contact', async (r) => {
      bodies.push(new URLSearchParams(r.request().postData() ?? ''));
      await r.fulfill({ json: { status: 200, message: 'Thanks, we have your message.' } });
    });
    await page.goto(`${ORIGIN}/contact/?utm_source=news&token=SECRET&email=a%40b.example#access_token=T`, { referer: `${ORIGIN}/elsewhere?session=S` });
    await page.fill('#n', 'Jane');
    await page.fill('#e', 'jane@client.example');
    await page.fill('#c', 'We need our boards moved from Asana, about 40 projects.');
    await page.click('button[type=submit]');
    await page.locator('[data-ms-status]').filter({ hasText: 'Thanks' }).waitFor();
    const b = bodies[0];
    assert.equal(b.get('pageUrl'), `${ORIGIN}/contact/?utm_source=news`);
    assert.equal(b.get('landingURL'), `${ORIGIN}/contact/?utm_source=news`);
    for (const v of [...b.values()]) assert.ok(!/SECRET|a%40b|access_token|session=S/.test(v), v);
    await page.close();
  });
});
