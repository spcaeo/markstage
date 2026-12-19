// Leaving a page and opening the next one in a browser test (support.mjs passes both on to the tests).

/**
 * A fresh start for the next page: the tab goes to about:blank first, so the editor loads anew. When the editor is
 * still moving (a redirect, a hash change, an entry opening), the browser can abort that navigation
 * (net::ERR_ABORTED) or leave it waiting; each try waits 5 s at most for the blank page to commit and it is tried
 * again a few times instead of failing the test. Every e2e file uses this, never a bare goto('about:blank')
 * (test/e2e-hygiene.test.mjs).
 */
export const blank = (page) => unlessAborted(page, () => page.goto('about:blank', { waitUntil: 'commit', timeout: 5000 }));

/**
 * `url` in a fresh tab: blank(page), then the address. The browser can abort that second navigation in the same way,
 * while it is still leaving the page before; then both are done again. Never blank(page) and a page.goto() of one's
 * own after it (test/e2e-hygiene.test.mjs).
 */
export const visit = (page, url) =>
  unlessAborted(page, async () => {
    await blank(page);
    await page.goto(url);
  }, /ERR_ABORTED|interrupted by another navigation/);

/** Does `go`, again (4 times at most) when the browser gave the navigation up; any other failure is the test's. */
async function unlessAborted(page, go, again = /ERR_ABORTED|interrupted by another navigation|Timeout/) {
  for (let i = 0; ; i++) {
    try {
      await go();
      return;
    } catch (e) {
      if (i >= 4 || !again.test(String(e?.message))) throw e;
      await page.waitForTimeout(200);
    }
  }
}
