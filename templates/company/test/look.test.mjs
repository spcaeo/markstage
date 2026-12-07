// How the pages look at four widths in light and dark: no sideways scroll, no text under 12px, the header and the footer
// are drawn; and, on a desktop window, every visible text reaches the contrast it needs (test/contrast.mjs). The pages are
// the landing pages, a post, the blog list, a topic hub, an author page and (when the site has a second copy) one page
// of that copy. A browser run on 127.0.0.1 against the built site (the test serves dist/ itself).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { REGIONAL, needSecondCopy } from './copies.mjs';
import { contrastProblems } from './contrast.mjs';
import { ensureBuilt, serveDist } from './pages-helpers.mjs';

const WIDTHS = [360, 768, 1280, 1920];
const LANDING = ['/', '/services/', '/services/consulting/', '/services/training/', '/about/', '/contact/', '/privacy/', '/thank-you/'];
// the other kinds of page: a post, the blog list, a topic hub, an author page, and one page of a second copy of the site
const OTHER = ['/guides/how-to-plan-a-rollout/', '/blog/', '/guides/', '/author/alex-rivera/', ...REGIONAL.slice(0, 1).map((l) => `${l.prefix}/`)];
const PAGES = [...LANDING, ...OTHER];
let server, browser;
before(async () => {
  ensureBuilt();
  server = await serveDist();
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function measure(page) {
  return page.evaluate(() => {
    // show everything that waits for a scroll, so its text is measured too
    document.querySelectorAll('[data-reveal]').forEach((e) => e.classList.add('is-in'));
    const root = document.documentElement;
    const small = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent.trim();
      const el = n.parentElement;
      if (!text || !el || el.closest('svg, script, style, noscript, template')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (parseFloat(cs.fontSize) < 12 - 0.01) small.push(`${el.tagName.toLowerCase()}.${el.className}: ${cs.fontSize} "${text.slice(0, 30)}"`);
    }
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    };
    return { scrollW: root.scrollWidth, innerW: innerWidth, small, header: box('.sitehead'), footer: box('.footer') };
  });
}

for (const theme of ['light', 'dark']) {
  for (const width of WIDTHS) {
    test(`${theme}, ${width}px: no sideways scroll, no text under 12px, header and footer drawn`, async () => {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
      try {
        await ctx.addInitScript((t) => localStorage.setItem('site-theme', t), theme);
        const page = await ctx.newPage();
        for (const url of PAGES) {
          await page.goto(server.origin + url, { waitUntil: 'load' });
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme, `${url} theme`);
          const m = await measure(page);
          assert.ok(m.scrollW <= m.innerW, `${url}: scrollWidth ${m.scrollW} is wider than the window ${m.innerW}`);
          assert.deepEqual(m.small, [], `${url}: text under 12px`);
          assert.ok(m.header && m.header.w > 0 && m.header.h > 40, `${url}: the header is drawn`);
          assert.ok(m.footer && m.footer.w > 0 && m.footer.h > 100, `${url}: the footer is drawn`);
        }
      } finally {
        await ctx.close();
      }
    });
  }
}

// Contrast on a desktop window, light and dark. Each page is read once; the footer is on every one of them.
for (const theme of ['light', 'dark']) {
  test(`${theme}: every visible text reaches 4.5 to 1 (3 to 1 for large text) on the landing pages, a post, the blog list, a topic hub, an author page and a regional page`, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' });
    try {
      // the region banner is a box that sits over the bottom of the page until it is answered; it is checked on its own below
      await ctx.addInitScript((t) => {
        localStorage.setItem('site-theme', t);
        localStorage.setItem('site-region', 'seen');
      }, theme);
      const page = await ctx.newPage();
      const problems = [];
      let footerChecked = 0;
      for (const url of PAGES) {
        await page.goto(server.origin + url, { waitUntil: 'load' });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme, `${url} theme`);
        problems.push(...(await contrastProblems(page, `${theme} ${url}`)));
        footerChecked += await page.evaluate(() => (document.querySelector('.footer')?.textContent ?? '').trim().length > 50 ? 1 : 0);
      }
      assert.equal(footerChecked, PAGES.length, 'the footer is on every page checked');
      assert.deepEqual(problems, []);
    } finally {
      await ctx.close();
    }
  });
}

// The region banner, on its own: a box that sits over the page, so its text is read against its own background.
for (const theme of ['light', 'dark']) {
  test(`${theme}: the region banner's text reaches the contrast it needs`, { skip: needSecondCopy }, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme, reducedMotion: 'reduce', locale: REGIONAL[0]?.code });
    try {
      await ctx.addInitScript((t) => localStorage.setItem('site-theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(`${server.origin}/`, { waitUntil: 'load' });
      await page.waitForSelector('[data-region-banner]:not([hidden])');
      assert.deepEqual(await contrastProblems(page, `${theme} banner`, '[data-region-banner]'), []);
    } finally {
      await ctx.close();
    }
  });
}

// The check must be able to fail, on a plain background and on a gradient (where it reads the real pixels).
test('the contrast check can fail: weak text on a plain background and on a gradient is found, strong text is not', async () => {
  const ctx = await browser.newContext({ viewport: { width: 600, height: 400 } });
  try {
    const page = await ctx.newPage();
    const html = (inner) => `<!doctype html><body style="margin:0;font:16px sans-serif">${inner}</body>`;
    await page.setContent(html('<p style="margin:0;padding:8px;background:#fff;color:#999">weak on plain</p>'));
    assert.equal((await contrastProblems(page, 'plain weak')).length, 1);
    await page.setContent(html('<p style="margin:0;padding:8px;background:#fff;color:#444">strong on plain</p><p style="margin:0;padding:8px;background:#fff;color:#999;font-size:30px">large and 2.8 to 1: still weak</p>'));
    assert.equal((await contrastProblems(page, 'plain strong')).length, 1, 'only the large weak text is found (3 to 1 is needed)');
    // a gradient that is dark at one end and light at the other: white text is fine on the dark end only
    await page.setContent(html('<div style="padding:8px;background:linear-gradient(90deg,#000,#fff)"><p style="margin:0;color:#fff;width:550px">white text over a gradient that reaches white</p></div>'));
    assert.equal((await contrastProblems(page, 'gradient weak')).length, 1, 'the worst point of the gradient decides');
    await page.setContent(html('<div style="padding:8px;background:linear-gradient(90deg,#000,#223)"><p style="margin:0;color:#fff;width:550px">white text over a dark gradient</p></div>'));
    assert.deepEqual(await contrastProblems(page, 'gradient strong'), []);
  } finally {
    await ctx.close();
  }
});
