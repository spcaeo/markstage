// Two people with a preview open at once, on a real `astro dev` (the draft-site fixture), each in a browser context of
// their own. The preview has one copy of the site, so each page load puts one person's unsaved state in it, and the
// dev server tells every open page to load again: the two must not make each other load without end
// (src/preview/hmr.mjs; test/preview-two.test.mjs has the same with a stand-in dev server).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { as } from '../test/helpers.mjs';
import { onServer } from './draft-site.mjs';
import { PANEL_PAGE_PORTS, pw, skip } from './support.mjs';

const ORIGIN = `http://127.0.0.1:${PANEL_PAGE_PORTS[1]}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('two people previewing at once, on a real site', { skip, timeout: 240_000 }, () => {
  let s, browser;
  before(async () => {
    s = await onServer('two-previews');
    browser = await pw.chromium.launch();
  });
  after(async () => {
    await browser?.close();
    await s?.close();
    s?.site.remove();
  });

  /** An editor with the preview of a page open. */
  async function person(id) {
    const c = await as({ app: s.app, base: s.base, config: s.app.config }, 'editor');
    const ctx = await browser.newContext();
    const signedIn = await ctx.request.post(`${s.base}/markstage/api/auth/login`, { headers: { Origin: s.base }, data: { email: c.user.email, password: c.user.password } });
    assert.equal(signedIn.status(), 200);
    const page = await ctx.newPage();
    page.setDefaultTimeout(60_000);
    const me = { page, loads: 0, close: () => ctx.close() };
    const { json } = await c.get(`/collections/pages/entries/${id}`);
    me.heading = (value) => [{ op: 'set', path: 'sections.0.value.heading', value }];
    me.push = async (value) => assert.equal((await c.put(`/preview/pages/${id}/state`, { baseVersion: json.version, changes: me.heading(value) })).status, 200);
    me.draw = async (value) => (await c.post(`/preview/pages/${id}/draw`, { path: json.data.uri, baseVersion: json.version, changes: me.heading(value) })).json;
    me.open = async () => {
      await page.goto(`${ORIGIN}/markstage/preview/pages/${id}/`);
      await page.locator('[data-ms-section="0"] h2').waitFor();
      page.on('load', () => me.loads++);
    };
    me.shows = (text) => page.locator('[data-ms-section="0"] h2', { hasText: text }).waitFor();
    return me;
  }

  test('both pages stay, each with its own words; one’s changes and drawings do not reach the other', async () => {
    const [a, b] = [await person('home'), await person('home')];
    await a.push('Words of A');
    await b.push('Words of B');
    await a.open();
    await b.open();
    await b.shows('Words of B');
    await sleep(10_000);
    // a first visit may load once more while the dev server gets its packages ready
    assert.ok(a.loads <= 2 && b.loads <= 2, `loaded again ${a.loads} and ${b.loads} times in 10 s`);
    await a.shows('Words of A');
    await b.shows('Words of B');

    const before = [a.loads, b.loads];
    await a.push('A, once more');
    await a.shows('A, once more');
    await b.push('B, once more');
    await b.shows('B, once more');
    await sleep(3000);
    assert.ok(a.loads <= before[0] + 2 && b.loads <= before[1] + 2, `${a.loads - before[0]} and ${b.loads - before[1]} loads for one change each`);
    await a.shows('A, once more');

    const then = [a.loads, b.loads];
    for (const words of ['Drawn 1', 'Drawn 2', 'Drawn 3']) assert.match((await a.draw(words)).html ?? '', new RegExp(words));
    await sleep(3000);
    assert.deepEqual([a.loads, b.loads], then, 'a drawing loads no page');
    await b.shows('B, once more');
    await b.push('B, after the drawings');
    await b.shows('B, after the drawings');
    await a.close();
    await b.close();
  });
});
