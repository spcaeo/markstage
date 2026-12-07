// The contact form: the fields, the checks, the post to Markstage's forms route and the answer shown in place, a plain
// failure message that keeps what was typed, and a normal form post when the script does not run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { ORIGIN, root, scrollTo, settings, settle, startSite } from './cta-server.mjs';

const site = settings();
let GUIDE; // set once the server is up (its port is free, so it is not known earlier)
const ENDPOINT = '/markstage/forms/contact';
let stop;
let browser;
before(async () => {
  stop = await startSite();
  GUIDE = `${ORIGIN}/styleguide/cta/`;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await stop?.();
});

async function open(url = GUIDE, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  if (options.javaScriptEnabled !== false) await settle(page);
  return { context, page, errors };
}
const fill = async (page, values = {}) => {
  const v = { name: 'Sam Taylor', email: 'sam@example.com', phone: '', message: 'We would like to talk about a new rollout.', ...values };
  await page.fill('#cf-name', v.name);
  await page.fill('#cf-email', v.email);
  await page.fill('#cf-phone', v.phone);
  await page.fill('#cf-message', v.message);
};

test('the form has its fields, a hidden honeypot and a post address on the site\'s own host', async () => {
  const html = fs.readFileSync(path.join(root, 'dist/styleguide/cta/index.html'), 'utf8');
  assert.match(html, /<form[^>]*method="post"[^>]*action="\/markstage\/forms\/contact"/);
  // a post made without the script still carries a start time, so it is not kept as spam for lacking one
  assert.match(html, /<noscript><input type="hidden" name="started" value="\d{13}"/);
  const { context, page } = await open();
  const names = await page.locator('[data-contact-form] [name]').evaluateAll((els) => els.map((e) => e.name));
  assert.deepEqual(names, ['name', 'email', 'phone', 'service_type', 'message', 'hp_website']);
  assert.deepEqual(await page.locator('#cf-service option').allTextContents(), ['Not sure yet', ...site.services.map((s) => s.label)]);
  // the honeypot cannot be seen or reached
  assert.equal(await page.locator('#cf-hp').evaluate((e) => e.closest('[aria-hidden="true"]') !== null && e.tabIndex === -1), true);
  assert.equal(await page.locator('#cf-hp').evaluate((e) => e.closest('.visually-hidden').getBoundingClientRect().width <= 1), true, 'a one pixel box');
  await context.close();
});

test('?service= chooses the service', async () => {
  const { context, page } = await open(`${GUIDE}?service=${site.services[1].id}`);
  assert.equal(await page.locator('#cf-service').inputValue(), site.services[1].label);
  await context.close();
});

test('an empty or wrong form is not sent, and says what to fix', async () => {
  const { context, page } = await open();
  let posts = 0;
  await page.route(`**${ENDPOINT}`, (r) => (posts++, r.fulfill({ json: { status: 200 } })));
  await scrollTo(page, '#form', 80);
  await page.getByRole('button', { name: 'Send message' }).click();
  assert.equal(posts, 0);
  const errors = await page.locator('.field__err').allTextContents();
  assert.equal(errors.filter(Boolean).length, 3, `name, email and message (${errors})`);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'cf-name', 'the first problem has the cursor');
  await fill(page, { email: 'not an address', phone: 'abc', message: 'short' });
  await page.getByRole('button', { name: 'Send message' }).click();
  assert.equal(posts, 0);
  assert.equal((await page.locator('.field__err').allTextContents()).filter(Boolean).length, 3, 'email, phone and message');
  await context.close();
});

test('a good form is posted to Markstage and the answer is shown in place', async () => {
  const { context, page, errors } = await open();
  const requests = [];
  await page.route(`**${ENDPOINT}`, async (r) => {
    requests.push({ method: r.request().method(), body: new URLSearchParams(r.request().postData() ?? ''), type: r.request().headers()['content-type'] });
    await r.fulfill({ json: { status: 200, message: 'Thanks, we have it.' } });
  });
  // a call to action clicked earlier in the visit is sent along
  await page.locator('.faq-ask__btn').scrollIntoViewIfNeeded();
  await page.locator('.faq-ask__btn').click();
  await page.keyboard.press('Escape');
  await scrollTo(page, '#form', 80);
  await fill(page, { phone: '+1 555 010 1234' });
  await page.selectOption('#cf-service', { label: site.services[2].label });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.locator('[data-form-status]').getByText('Thanks, we have it.').waitFor();
  assert.equal(requests.length, 1);
  const { method, body, type } = requests[0];
  assert.equal(method, 'POST');
  assert.match(type, /application\/x-www-form-urlencoded/);
  assert.deepEqual([body.get('name'), body.get('email'), body.get('phone'), body.get('service_type'), body.get('message')], ['Sam Taylor', 'sam@example.com', '+1 555 010 1234', site.services[2].label, 'We would like to talk about a new rollout.']);
  assert.equal(body.get('hp_website'), '', 'the honeypot stays empty');
  const started = Number(body.get('started'));
  assert.ok(started > t0 - 60000 && started < t0, `started is the time the form appeared (${started})`);
  assert.equal(body.get('pageUrl'), GUIDE);
  assert.equal(body.get('cta_source'), 'faq-ask');
  assert.equal(body.get('landingURL'), GUIDE);
  // in place: the page stays, the fields give way to the answer
  assert.equal(page.url(), GUIDE);
  assert.equal(await page.locator('.cform__fields').isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a failed post says so plainly and keeps what was typed', async () => {
  const { context, page, errors } = await open();
  let mode = 'down';
  await page.route(`**${ENDPOINT}`, (r) => {
    if (mode === 'down') return r.abort('connectionrefused');
    if (mode === 'limit') return r.fulfill({ status: 429, json: { status: 429, error: 'You have already written to us today.' } });
    return r.fulfill({ json: { status: 200 } });
  });
  await scrollTo(page, '#form', 80);
  await fill(page, { phone: '+1 555 010 1234' });
  const send = page.getByRole('button', { name: 'Send message' });
  await send.click();
  const status = page.locator('[data-form-status]');
  await status.getByText('did not go through').waitFor();
  assert.equal(await page.inputValue('#cf-name'), 'Sam Taylor');
  assert.equal(await page.inputValue('#cf-message'), 'We would like to talk about a new rollout.');
  assert.equal(await page.inputValue('#cf-phone'), '+1 555 010 1234');
  assert.equal(await send.isEnabled(), true, 'it can be tried again');
  assert.equal(await status.getAttribute('role'), 'alert');
  // Markstage's own words come first when it gives them
  mode = 'limit';
  await send.click();
  await status.getByText('already written to us today').waitFor();
  assert.equal(await page.inputValue('#cf-name'), 'Sam Taylor');
  // and the next try goes through
  mode = 'ok';
  await send.click();
  await status.getByText('Thank you. Your message was sent.').waitFor();
  assert.deepEqual(errors.filter((e) => !/Failed to fetch/.test(e)), []);
  await context.close();
});

test('without the script the form posts normally and goes on to the thank-you page', async () => {
  const { context, page } = await open(GUIDE, { javaScriptEnabled: false });
  let body;
  await page.route(`**${ENDPOINT}`, (r) => {
    body = new URLSearchParams(r.request().postData() ?? '');
    return r.fulfill({ status: 303, headers: { location: '/thank-you/' }, body: '' });
  });
  await fill(page);
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.waitForURL(`${ORIGIN}/thank-you/`);
  assert.equal(body.get('name'), 'Sam Taylor');
  assert.equal(body.get('message'), 'We would like to talk about a new rollout.');
  assert.match(body.get('started'), /^\d{13}$/, 'a start time, so it is not kept as spam');
  assert.equal(body.get('hp_website'), '');
  await context.close();
});
