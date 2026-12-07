// The exit popup, the region banner and the sticky bar stay out of the Markstage editor's canvas (the page shown in a
// frame, or a page carrying the editor's field markers): they neither cover the page being edited nor spend the
// visitor's once-a-day popup. The same page as a visitor sees it still gets all three (the control in each test).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { needSecondCopy } from './copies.mjs';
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

/** Scrolls down the page, then moves the pointer out through the top of the window, and reads what the page did. The
 *  sticky bar is read before the pointer leaves (an open popup hides it). */
async function behave(frame) {
  const stickyShown = await frame.evaluate(async () => {
    const room = document.documentElement.scrollHeight - innerHeight;
    for (const k of [0.3, 0.5]) {
      scrollTo(0, room * k);
      await new Promise((done) => setTimeout(done, 400));
    }
    return document.querySelector('[data-sticky-cta]')?.classList.contains('is-on') === true;
  });
  await frame.evaluate(async () => {
    document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1, relatedTarget: null, bubbles: true }));
    await new Promise((done) => setTimeout(done, 400));
  });
  return frame.evaluate((sticky) => ({
    exitOpen: document.querySelector('[data-exit]')?.open === true,
    exitSpent: localStorage.getItem('site-exit-popup-shown') !== null,
    stickyShown: sticky,
    bannerShown: document.querySelector('[data-region-banner]')?.hidden === false,
    regionAnswered: localStorage.getItem('site-region') !== null,
  }), stickyShown);
}

/** A British browser on the American home page: the visitor who gets the banner. */
async function visitor() {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-GB' });
  return { context, page: await context.newPage() };
}

test('control: a visitor on the page gets the exit popup, the sticky bar and (with a second copy) the region banner', async () => {
  const { context, page } = await visitor();
  try {
    await page.goto(`${ORIGIN}/`);
    await settle(page);
    const seen = await behave(page);
    assert.equal(seen.exitOpen, true, 'the exit popup opens');
    // the banner is the site's offer of its other copy: a site with one copy has none
    if (!needSecondCopy) assert.equal(seen.bannerShown, true, 'the region banner shows');
    assert.equal(seen.stickyShown, true, 'the sticky bar shows');
  } finally {
    await context.close();
  }
});

test('in a frame (the editor canvas) none of the three runs, and the once-a-day popup is not spent', async () => {
  const { context, page } = await visitor();
  try {
    await page.route(`${ORIGIN}/canvas-test/`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><iframe src="/" style="width:1300px;height:850px;border:0"></iframe>` }));
    await page.goto(`${ORIGIN}/canvas-test/`);
    const frame = page.frameLocator('iframe');
    await frame.locator('main h1').waitFor();
    const inner = page.frames().find((f) => f !== page.mainFrame());
    await settle(page);
    assert.equal(await inner.evaluate(() => window.top !== window), true, 'the page is framed');
    const seen = await behave(inner);
    assert.deepEqual(seen, { exitOpen: false, exitSpent: false, stickyShown: false, bannerShown: false, regionAnswered: false });
  } finally {
    await context.close();
  }
});

test('a page carrying the editor\'s field markers runs none of the three either', async () => {
  const { context, page } = await visitor();
  try {
    // the markers a build made for editing writes next to each editable value
    await page.route(`${ORIGIN}/`, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace('<main ', '<main data-ms-section="test" ');
      await route.fulfill({ response, body });
    });
    await page.goto(`${ORIGIN}/`);
    await settle(page);
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-ms-section]').length), 1, 'the marker is there');
    const seen = await behave(page);
    assert.deepEqual(seen, { exitOpen: false, exitSpent: false, stickyShown: false, bannerShown: false, regionAnswered: false });
  } finally {
    await context.close();
  }
});
