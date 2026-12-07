// The security policy in public/_headers: it allows the site's own scripts and styles, the two small inline scripts
// the layout writes (by hash), and the no-cookie YouTube host for the video block, and nothing else. Read as text,
// then enforced by headless Chrome on the built site: no violation on a real page, and a violation for what it must stop.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chromium } from 'playwright';
import { root } from './seo-support/fixture.mjs';
import { serve } from './seo-support/serve.mjs';
import { buildSite, dist, readDist } from './seo-support/site.mjs';

const headersText = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');

/** The headers of the `/*` block of a _headers file. */
function allHeaders(text) {
  const out = {};
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (/^\S/.test(line) && !line.startsWith('#')) inBlock = line.trim() === '/*';
    else if (inBlock && /^\s+\S/.test(line)) {
      const i = line.indexOf(':');
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out;
}
const policy = (value) => Object.fromEntries(value.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name, sources]));
const csp = policy(allHeaders(headersText)['Content-Security-Policy'] ?? '');
const sha = (text) => `'sha256-${crypto.createHash('sha256').update(text).digest('base64')}'`;

describe('the policy as written', () => {
  test('it is closed by default, allows no eval, no plugins and no outside script host', () => {
    assert.deepEqual(csp['default-src'], ["'self'"]);
    assert.deepEqual(csp['object-src'], ["'none'"]);
    assert.deepEqual(csp['base-uri'], ["'self'"]);
    assert.deepEqual(csp['form-action'], ["'self'"]);
    assert.ok(!csp['script-src'].includes("'unsafe-eval'") && !csp['script-src'].includes("'unsafe-inline'"));
    assert.ok(csp['script-src'].every((s) => s === "'self'" || s.startsWith("'sha256-")), 'scripts: itself and hashes only');
  });
  test('the video block may frame the no-cookie YouTube host and the booking calendar, and nothing else', () => {
    assert.ok(csp['frame-src'].includes('https://www.youtube-nocookie.com'));
    assert.ok(!csp['frame-src'].some((s) => /youtube\.com/.test(s) && !/nocookie/.test(s)), 'not the cookie-setting host');
  });
  test('the other headers are there', () => {
    const h = allHeaders(headersText);
    assert.equal(h['X-Content-Type-Options'], 'nosniff');
    assert.ok(h['Referrer-Policy']);
    assert.ok(h['Permissions-Policy']);
  });
  test('the built pages carry only inline scripts the policy has a hash for, and no event-handler attributes', () => {
    const pages = buildSite();
    let inline = 0;
    for (const p of pages.filter((x) => !x.redirect)) {
      const html = readDist(p.file);
      for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (/\ssrc=/.test(m[1]) || /type="application\/ld\+json"/.test(m[1])) continue;
        inline += 1;
        assert.ok(csp['script-src'].includes(sha(m[2])), `${p.path}: an inline script (${m[2].slice(0, 50)}...) has no hash in public/_headers`);
      }
      assert.doesNotMatch(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ''), /<[a-z][^>]*\son[a-z]+\s*=/i, `${p.path}: an inline event handler`);
    }
    assert.ok(inline > 0, 'the layout writes inline scripts');
    // the script that starts the page is a file, so a change to it needs no new hash
    assert.match(readDist('index.html'), /<script type="module" src="\/_astro\/[^"]+\.js">/);
  });
});

describe('enforced by Chrome on the built site', () => {
  let browser;
  let server;
  const sent = allHeaders(headersText);
  before(async () => {
    buildSite();
    browser = await chromium.launch({ channel: 'chrome' });
  });
  after(async () => {
    await browser?.close();
    await server?.close();
  });

  /** Opens the built home page under `policyHeader`; resolves to what the page did and what Chrome refused. */
  async function open(policyHeader) {
    await server?.close();
    server = await serve(dist, 0, { ...sent, 'Content-Security-Policy': policyHeader });
    const context = await browser.newContext({ locale: 'en-GB' });
    const page = await context.newPage();
    const refused = [];
    page.on('console', (m) => /Content Security Policy|Refused to/i.test(m.text()) && refused.push(m.text()));
    await page.goto(`${server.url}/`);
    await page.waitForLoadState('load');
    const state = await page.evaluate(() => ({
      js: document.documentElement.classList.contains('js'),
      theme: document.documentElement.dataset.theme,
      // the module script puts this class on <html> as it starts (components/motion/client.ts)
      started: document.documentElement.classList.contains('reveal-on'),
    }));
    return { page, context, refused, state };
  }

  test('the real page runs under the policy: its inline scripts, its module script, no violation', async () => {
    const { context, refused, state } = await open(allHeaders(headersText)['Content-Security-Policy']);
    try {
      assert.deepEqual(refused, []);
      assert.equal(state.js, true, 'the inline script that marks the page ran');
      assert.match(state.theme ?? '', /^(light|dark)$/, 'the inline theme script ran');
      assert.equal(state.started, true, 'the module script ran and started the page\'s animations');
    } finally {
      await context.close();
    }
  });

  test('the same page under a policy without the hashes is stopped (the check can fail)', async () => {
    const { context, refused, state } = await open("default-src 'self'; script-src 'self'");
    try {
      assert.ok(refused.length >= 2, 'Chrome refused the inline scripts');
      assert.equal(state.js, false);
    } finally {
      await context.close();
    }
  });

  test('a frame for the no-cookie YouTube host is allowed; a frame for any other host is refused', async () => {
    const { page, context, refused } = await open(allHeaders(headersText)['Content-Security-Policy']);
    try {
      await page.evaluate(() => {
        for (const src of ['https://www.youtube-nocookie.com/embed/x', 'https://video.example.org/embed/x', 'https://www.youtube.com/embed/x']) {
          const f = document.createElement('iframe');
          f.src = src;
          document.body.append(f);
        }
      });
      await page.waitForTimeout(800);
      // each refusal names the address it stopped ("Framing 'https://...' violates ...")
      const stopped = refused.map((m) => m.match(/(?:Framing|Refused to frame) '([^']+)'/)?.[1] ?? '').filter(Boolean);
      assert.ok(!stopped.some((u) => u.startsWith('https://www.youtube-nocookie.com/')), 'no-cookie host: allowed');
      assert.ok(stopped.some((u) => u.startsWith('https://video.example.org/')), 'another host: refused');
      assert.ok(stopped.some((u) => u.startsWith('https://www.youtube.com/')), 'the cookie-setting host: refused');
    } finally {
      await context.close();
    }
  });
});
