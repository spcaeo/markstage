// With scripts off the browser itself checks the contact form's required fields (the form has no `novalidate`); with
// scripts on, the site's own messages are shown and the browser's pop-ups are off (form.ts sets noValidate).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { ORIGIN, settle, startSite } from './cta-server.mjs';

let stop;
let browser;
before(async () => {
  stop = await startSite();
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await stop?.();
});

test('with scripts off, an empty contact form is stopped by the browser and nothing is sent', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    const sent = [];
    page.on('request', (r) => r.method() === 'POST' && sent.push(r.url()));
    await page.goto(`${ORIGIN}/contact/`);
    const state = await page.evaluate(() => {
      const form = document.querySelector('[data-contact-form]');
      return { hasNovalidate: form.hasAttribute('novalidate'), valid: form.checkValidity(), invalid: [...form.querySelectorAll(':invalid')].map((f) => f.name) };
    });
    assert.equal(state.hasNovalidate, false, 'the form does not switch the browser\'s check off');
    assert.equal(state.valid, false);
    assert.deepEqual(state.invalid, ['name', 'email', 'message']);
    await page.locator('[data-contact-form] button[type="submit"]').click();
    await page.waitForTimeout(300);
    assert.deepEqual(sent, [], 'no post was made');
    assert.equal(new URL(page.url()).pathname, '/contact/', 'the visitor is still on the form');
  } finally {
    await context.close();
  }
});

test('with scripts on, the browser\'s own check is switched off and the site\'s messages show', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/contact/`);
    await settle(page);
    assert.equal(await page.evaluate(() => document.querySelector('[data-contact-form]').noValidate), true);
    await page.locator('[data-contact-form] button[type="submit"]').click();
    assert.ok((await page.locator('[data-contact-form] .field__err').first().textContent())?.trim(), 'the site\'s own message for the first field');
  } finally {
    await context.close();
  }
});
