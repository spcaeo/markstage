// What is changed in the panel shows on the page before a save (issue #35), in a real browser at 1440, on a real site
// (packages/astro/test/fixtures/draft-site) drawn by a real `astro dev`, in both setups: the editor in `astro dev`
// itself, and the editor on a server whose preview runs the site on an origin of its own. A choice, a picture, a
// list, a section moved or deleted, an undo: the page follows in a moment, only the sections that changed are touched,
// their scripts and styles work, text in them is edited in place, and no file changes until Save. Typing on the page
// is never disturbed; a late answer, a page that cannot be drawn, a server that does not answer and a site that did
// not ask for this all leave the page as it is, and Save works. The browser and the servers are closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { ASTRO, makeSite, onServer } from './draft-site.mjs';
import { PANEL_PAGE_PORTS, SHOTS, blank, pw, skip } from './support.mjs';

const DEV_PORT = PANEL_PAGE_PORTS[2];
const HOME = 'src/content/pages/home.json';

/** Stops a dev server started here, by its own process, and waits for it. */
const stopped = (child) =>
  new Promise((r) => {
    if (child.exitCode !== null || child.signalCode !== null) return r();
    const t = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('exit', () => (clearTimeout(t), r()));
    child.kill('SIGTERM');
  });

async function up(url, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not yet */
    }
  }
  throw new Error(`${url} did not answer within ${ms / 1000} s`);
}

/** The editor in the site's own `astro dev`. */
async function inDev() {
  const site = makeSite();
  const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  delete env.MARKSTAGE_PREVIEW;
  const dev = spawn(process.execPath, [ASTRO, 'dev', '--host', '127.0.0.1', '--port', String(DEV_PORT), '--ignore-lock'], { cwd: site.dir, env, stdio: 'ignore' });
  const base = `http://127.0.0.1:${DEV_PORT}`;
  try {
    await up(`${base}/`, 60_000);
  } catch (e) {
    await stopped(dev);
    throw e;
  }
  return { site, base, signIn: async () => {}, close: () => stopped(dev) };
}

for (const [name, start] of [['in astro dev', inDev], ['on a server, its preview on an origin of its own', onServer]]) {
  describe(`the page follows the panel before a save, ${name}`, { skip, timeout: 300_000 }, () => {
    let s, browser, ctx, page;
    const draws = [];
    const errors = [];
    const frame = () => page.frameLocator('.msp-frame');
    const section = (i) => frame().locator(`[data-ms-section="${i}"]`);
    const field = (p) => page.locator(`.msp-panel [data-path="${p}"]`);
    const inPage = (fn, arg) => page.locator('.msp-frame').elementHandle().then((h) => h.contentFrame()).then((f) => f.evaluate(fn, arg));
    /** The caret at the end of the field being typed in. */
    const caretToEnd = () =>
      inPage(() => {
        const r = document.createRange();
        r.selectNodeContents(document.querySelector('.ms-editing'));
        r.collapse(false);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      });
    const undo = async (keys = 'ControlOrMeta+z') => {
      await page.locator('.msp-outline__title').click();
      await page.keyboard.press(keys);
    };
    const save = async () => {
      await page.locator('.msp-outline__title').click();
      await page.keyboard.press('ControlOrMeta+s');
      await page.locator('.ms-status[data-status="saved"]').waitFor();
    };
    const drawn = (n) => page.waitForFunction((x) => window.__drawn >= x, n);

    /** Opens a page in the editor with section `sec` selected; marks the page and its sections, to tell them later. */
    async function open(id = 'home', sec = 0) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.goto(`${s.base}/markstage/#/p/pages/${id}?sec=${sec}`);
      await section(0).locator('h2').waitFor({ timeout: 60_000 });
      await page.waitForFunction(() => document.querySelector('.ms-status')?.dataset.status !== 'loading');
      await page.evaluate(() => {
        window.__drawn = 0;
        addEventListener('message', (e) => e.data?.markstage === 'page:drawn' && e.data.ok && window.__drawn++);
      });
      await field(`sections.${sec}.value.heading`).waitFor();
      // the page agent is on: its style is in the page
      const f = await (await page.locator('.msp-frame').elementHandle()).contentFrame();
      await f.waitForFunction(() => [...document.querySelectorAll('style')].some((x) => x.textContent.includes('.ms-editing')));
      await inPage(() => {
        window.__same = true;
        document.querySelectorAll('[data-ms-section]').forEach((el, i) => (el.__was = i));
      });
      draws.length = 0;
      errors.length = 0;
    }
    /** The files as they were, with the editor closed: what a dev server says of it reaches no test. */
    const reset = async () => {
      await blank(page);
      // on Linux Vite's file watcher misses the second of two writes within 50 ms, and a save may be just before this
      await page.waitForTimeout(200);
      s.site.git('checkout', '-q', 'HEAD', '--', '.');
      if (s.first !== s.site.git('rev-parse', 'HEAD').trim()) s.site.git('reset', '-q', '--hard', s.first);
      await page.waitForTimeout(800);
    };

    before(async () => {
      s = await start();
      s.first = s.site.git('rev-parse', 'HEAD').trim();
      browser = await pw.chromium.launch();
      ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
      page = await ctx.newPage();
      page.setDefaultTimeout(15_000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => r.url().endsWith('/draw') && draws.push(JSON.parse(r.postData() ?? '{}').changes));
      await s.signIn(page);
    });
    afterEach(async (t) => {
      if (SHOTS && !t.passed) await page.screenshot({ path: path.join(SHOTS, `fail-${t.name.slice(0, 20).replace(/\W+/g, '-')}.png`) }).catch(() => {});
    });
    after(async () => {
      await ctx?.close();
      await browser?.close();
      await s?.close();
      s?.site.remove();
    });

    test('a choice: the page changes in a moment, nothing is written, and focus, scroll and the other sections stay', async () => {
      await reset();
      await open();
      const before = s.site.read(HOME);
      await inPage(() => scrollTo({ top: 200, behavior: 'instant' }));
      const select = field('sections.0.value.tone').locator('select');
      await select.focus();
      await select.selectOption('dark');
      await frame().locator('[data-ms-section="0"][data-tone="dark"]').waitFor();
      assert.equal(await section(0).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(20, 20, 30)');
      assert.ok(await select.evaluate((el) => el === document.activeElement), 'the focus stays in the panel');
      assert.deepEqual(await inPage(() => ({ same: window.__same, y: scrollY, was: [...document.querySelectorAll('[data-ms-section]')].map((el) => el.__was) })), { same: true, y: 200, was: [0, 1, 2] });
      assert.equal(s.site.read(HOME), before);
      assert.equal(s.site.git('status', '--porcelain'), '');
      // another visit of the page, in the same browser, has none of it
      if (name === 'in astro dev') assert.match(await (await fetch(`${s.base}/`)).text(), /data-tone="light"/);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-on-page-${name === 'in astro dev' ? 'dev' : 'server'}.png`) });
      // undo and redo
      await undo();
      await frame().locator('[data-ms-section="0"][data-tone="light"]').waitFor();
      await undo('ControlOrMeta+Shift+z');
      await frame().locator('[data-ms-section="0"][data-tone="dark"]').waitFor();
      assert.equal(await section(0).evaluate((el) => el.__was), 0);
      assert.deepEqual(errors, []);
    });

    test('Markdown typed on the page: undo, redo and undo again are on the page too', async () => {
      const file = path.join(s.site.dir, HOME);
      await reset();
      const data = s.site.json(HOME);
      data.sections[0].value.note = 'First words.\n\nSecond words.';
      fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
      s.site.git('commit', '-q', '-am', 'A note');
      await page.waitForTimeout(800);
      await open();
      const words = () => frame().locator('.note p').allTextContents();
      const become = async (last) => {
        await frame().locator('.note p', { hasText: new RegExp(`^${last.replaceAll('.', '\\.')}$`) }).waitFor();
        assert.deepEqual(await words(), ['First words.', last]);
      };
      await frame().locator('.note p').last().click();
      await frame().locator('.note.ms-editing').waitFor();
      await caretToEnd();
      await page.keyboard.type(' More.');
      await section(1).click({ position: { x: 5, y: 5 } });
      await become('Second words. More.');
      await page.waitForTimeout(800);
      assert.equal(draws.length, 0, 'typing asks for nothing');
      await undo();
      await become('Second words.');
      await undo('ControlOrMeta+Shift+z');
      await become('Second words. More.');
      await undo();
      await become('Second words.');
      assert.deepEqual(errors, []);
    });

    test('a list and its look: the new item is on the page, and its words are typed there and saved', async () => {
      await reset();
      await open('home', 1);
      await page.locator('.msp-panel').getByRole('button', { name: /^Add / }).click();
      await frame().locator('[data-ms-field="sections.1.value.items.2.title"]').waitFor({ state: 'attached' });
      await field('sections.1.value.items.2').locator('input').first().fill('Three');
      await frame().locator('.card', { hasText: 'Three' }).waitFor();
      assert.equal(await section(0).evaluate((el) => el.__was), 0, 'the section above is the same element');
      const card = frame().locator('[data-ms-field="sections.1.value.items.2.title"]');
      await card.click();
      await frame().locator('.card.ms-editing').waitFor();
      await caretToEnd();
      await page.keyboard.type(' more');
      await section(0).locator('h2').click();
      await save();
      assert.deepEqual(s.site.json(HOME).sections[1].value.items, [{ title: 'One' }, { title: 'Two' }, { title: 'Three more' }]);
    });

    test('a picture: the new one is on the page once the box is left, in the same section', async () => {
      await reset();
      await open('home', 0);
      await field('sections.0.value.picture').locator('input').first().fill('/dot.svg?new');
      await page.locator('.msp-outline__title').click();
      await section(0).locator('img.picture[src="/dot.svg?new"]').waitFor();
      assert.equal(await section(0).evaluate((el) => el.__was), 0);
      // taken out: the section has another shape, and comes back with the undo
      await field('sections.0.value.picture').locator('input').first().fill('');
      await page.locator('.msp-outline__title').click();
      await section(0).locator('img.picture').waitFor({ state: 'detached' });
      await undo(); // what is typed in one box is one step: the picture is the saved one again
      await section(0).locator('img.picture[src="/dot.svg"]').waitFor();
      assert.equal(s.site.git('status', '--porcelain'), '');
    });

    test('a section above the one being read grows: what is read stays where it is on the screen', async () => {
      await reset();
      await open('home', 1);
      await page.waitForTimeout(1000); // the editor scrolls the page to the selected section as it opens
      await inPage(() => {
        document.body.style.paddingBottom = '2000px'; // room to have the third section at the top of the screen
        scrollTo({ top: document.querySelector('[data-ms-section="2"]').getBoundingClientRect().top + scrollY + 40, behavior: 'instant' });
      });
      const look = () => inPage(() => ({ top: document.querySelector('[data-ms-section="2"]').getBoundingClientRect().top, height: document.querySelector('[data-ms-section="1"]').offsetHeight }));
      const was = await look();
      for (let i = 0; i < 3; i++) await page.locator('.msp-panel').getByRole('button', { name: /^Add / }).click();
      await frame().locator('[data-ms-field="sections.1.value.items.4.title"]').waitFor({ state: 'attached' });
      await page.waitForTimeout(300);
      const now = await look();
      assert.ok(Math.abs(was.top + 40) <= 1, `the third section is at the top: ${was.top}`);
      assert.ok(now.height > was.height, 'the section above is taller');
      assert.ok(Math.abs(now.top - was.top) <= 1, `${was.top} then ${now.top}`);
    });

    test('a section put in anew: its script runs for it once, its style is there, and no other section is set up twice', async () => {
      await reset();
      await open('home', 2);
      const button = section(2).locator('.counter');
      await frame().locator('.counter[data-ready="1"]').waitFor();
      await field('sections.2.value.start').locator('input').fill('7');
      await page.waitForTimeout(1200);
      assert.equal(draws.length, 0, 'typing asks for nothing');
      await page.locator('.msp-outline__title').click();
      await frame().locator('.counter[data-counter="7"][data-ready="1"]').waitFor();
      await button.evaluate((el) => el.click());
      assert.equal(await button.textContent(), '8', 'one listener');
      assert.equal(await button.evaluate((el) => getComputedStyle(el).borderTopColor), 'rgb(0, 128, 0)');
      assert.deepEqual(await inPage(() => [...document.querySelectorAll('[data-ms-section]')].map((el) => el.__was ?? 'new')), [0, 1, 'new']);
      // a second counter beside it: only the new one is set up
      await page.locator('.msp-sec[data-index="2"]').hover();
      await page.getByRole('button', { name: /Move or change “.*Count.*”/ }).click();
      await page.getByRole('menuitem', { name: /Duplicate/ }).click();
      await section(3).locator('.counter[data-ready="1"]').waitFor();
      assert.equal(await section(2).locator('.counter').getAttribute('data-ready'), '1');
      assert.equal(await section(2).locator('.counter').textContent(), '8', 'the first one was not touched');
      await section(3).locator('.counter').evaluate((el) => el.click());
      assert.equal(await section(3).locator('.counter').textContent(), '8');
      assert.deepEqual(errors, []);
    });

    test('a section deleted: the page has it out, and typing on the page goes to the right section, then is saved', async () => {
      await reset();
      await open('home', 0);
      await page.locator('.msp-sec[data-index="0"]').hover();
      await page.getByRole('button', { name: /Move or change “.*Welcome.*”/ }).click();
      await page.getByRole('menuitem', { name: /^Delete/ }).click();
      await frame().locator('[data-ms-section]').nth(2).waitFor({ state: 'detached' });
      assert.deepEqual(await inPage(() => [...document.querySelectorAll('[data-ms-section]')].map((el) => [el.dataset.msSection, el.__was])), [['0', 1], ['1', 2]]);
      const h = frame().locator('[data-ms-field="sections.1.value.heading"]');
      await h.click();
      await frame().locator('h2.ms-editing').waitFor();
      await caretToEnd();
      await page.keyboard.type('er');
      await section(0).click({ position: { x: 5, y: 5 } });
      await save();
      assert.deepEqual(s.site.json(HOME).sections.map((x) => x.value.heading), ['What we do', 'Counter']);
    });

    /** Deletes section `i` from its menu without taking the focus from the page, as a change made elsewhere would. */
    async function cut(i, title) {
      await page.locator(`.msp-sec[data-index="${i}"]`).hover();
      await page.getByRole('button', { name: new RegExp(`Move or change “.*${title}.*”`) }).evaluate((el) => el.click());
      await page.getByRole('menuitem', { name: /^Delete/ }).evaluate((el) => el.click());
    }
    const holdDraws = async () => {
      let go;
      const held = new Promise((r) => (go = r));
      await page.route('**/draw', async (r) => {
        await held;
        await r.continue().catch(() => {});
      });
      return go;
    };
    const headings = () => s.site.json(HOME).sections.map((x) => x.value.heading);
    const secOpen = () => page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('sec'));
    const typeAtEnd = async (locator, words) => {
      await locator.click();
      await frame().locator('h2.ms-editing').waitFor();
      await caretToEnd();
      await page.keyboard.type(words);
    };

    test('a section deleted, and a click on the page before it is drawn again: it waits, says so, and opens nothing wrong', async () => {
      await reset();
      await open('home', 1);
      const go = await holdDraws();
      await cut(0, 'Welcome');
      await page.locator('.msp-sec[data-index="2"]').waitFor({ state: 'detached' });
      const was = await secOpen();
      await section(1).locator('h2').click();
      await page.keyboard.type('lost');
      await page.getByText('The page is being drawn again with its sections as they are now').first().waitFor();
      await section(2).click({ position: { x: 5, y: 5 } });
      await page.waitForTimeout(300);
      assert.equal(await frame().locator('.ms-editing').count(), 0, 'nothing is edited that could be lost');
      assert.equal(await section(1).locator('h2').textContent(), 'What we do');
      assert.equal(await secOpen(), was, 'no other section is opened');
      go();
      await frame().locator('[data-ms-section]').nth(2).waitFor({ state: 'detached' });
      await typeAtEnd(section(0).locator('h2'), ' now');
      await section(1).click({ position: { x: 5, y: 5 } });
      await save();
      assert.deepEqual(headings(), ['What we do now', 'Count']);
      assert.deepEqual(errors, []);
    });

    test('typing on the page while its sections move about: every word is kept, in its own section', async () => {
      await reset();
      await open('home', 1);
      // the editor's own Undo, without taking the focus from the page
      const back = () => page.locator('[data-undo]').evaluate((el) => el.click());
      await cut(0, 'Welcome');
      await frame().locator('[data-ms-section]').nth(2).waitFor({ state: 'detached' });
      await section(0).locator('h2').click();
      await frame().locator('h2.ms-editing').waitFor();
      await caretToEnd();
      await back(); // "Welcome" is put back above the one being typed in
      await page.locator('.msp-sec[data-index="2"]').waitFor();
      await page.keyboard.type(' one');
      await page.waitForTimeout(900);
      await page.keyboard.type(' two');
      assert.equal(await section(0).locator('h2').textContent(), 'What we do one two', 'the page is not changed under the writer');
      await section(1).click({ position: { x: 5, y: 5 } });
      await section(2).waitFor();
      assert.deepEqual(await frame().locator('[data-ms-section] h2').allTextContents(), ['Welcome', 'What we do one two', 'Count']);
      // the one being typed in is taken out: the typing ends
      await page.locator('.msp-sec[data-index="1"]').hover();
      await page.getByRole('button', { name: /Move or change “.*What we do.*”/ }).click();
      await page.getByRole('menuitem', { name: /Duplicate/ }).click();
      await section(3).waitFor();
      await section(2).locator('h2').click();
      await frame().locator('h2.ms-editing').waitFor();
      await back();
      await frame().locator('.ms-editing').waitFor({ state: 'detached' });
      await section(3).waitFor({ state: 'detached' });
      await save();
      assert.deepEqual(headings(), ['Welcome', 'What we do one two', 'Count']);
      assert.deepEqual(errors, []);
    });

    test('a section deleted and no drawing to be had: the page is let go, and what is typed or clicked is the right section’s', async () => {
      for (const how of ['refused', 'offline', 'no answer']) {
        await reset();
        await open('home', 1);
        await page.route('**/draw', (r) => (how === 'refused' ? r.fulfill({ status: 422, contentType: 'application/json', body: '{"error":"not-drawn","message":"no"}' }) : how === 'offline' ? r.abort() : undefined));
        await cut(0, 'Welcome');
        // it waits for a drawing first: a click is tried until the page takes it
        const h = section(1).locator('h2');
        await page.waitForTimeout(how === 'no answer' ? 6500 : 1500);
        await typeAtEnd(h, ` (${how})`);
        assert.equal(await secOpen(), '0', 'the panel shows the section it is');
        await section(2).click({ position: { x: 5, y: 5 } });
        await page.waitForFunction(() => new URLSearchParams(location.hash.split('?')[1]).get('sec') === '1');
        await section(0).click({ position: { x: 5, y: 5 } });
        await page.getByText('This section was taken out').first().waitFor();
        assert.equal(await secOpen(), '1');
        await save();
        assert.deepEqual(headings(), [`What we do (${how})`, 'Count']);
        assert.deepEqual(errors, []);
      }
    });

    test('typing on the page is never disturbed by a drawing on its way', async () => {
      await reset();
      await open('home', 0);
      let hold;
      const held = new Promise((r) => (hold = r));
      await page.route('**/draw', async (r) => {
        await held;
        await r.continue().catch(() => {});
      });
      await field('sections.0.value.tone').locator('select').selectOption('dark');
      await page.waitForFunction(() => true);
      await page.waitForTimeout(600);
      assert.equal(draws.length, 1);
      const h = section(0).locator('h2');
      await h.click();
      await frame().locator('h2.ms-editing').waitFor();
      await caretToEnd();
      await page.keyboard.type(' to');
      hold();
      await page.waitForTimeout(1500);
      await page.keyboard.type(' us');
      assert.equal(await h.textContent(), 'Welcome to us');
      assert.equal(await h.evaluate((el) => el.classList.contains('ms-editing') && el.contains(getSelection().anchorNode)), true, 'the caret is where it was');
      assert.equal(await section(0).getAttribute('data-tone'), 'light', 'not while typing');
      await section(1).click({ position: { x: 5, y: 5 } });
      await frame().locator('[data-ms-section="0"][data-tone="dark"]').waitFor();
      assert.equal(await h.textContent(), 'Welcome to us');
    });

    test('a late answer does not cover a newer one', async () => {
      await reset();
      await open('home', 0);
      let n = 0;
      await page.route('**/draw', async (r) => {
        if (n++ < 2) await new Promise((f) => setTimeout(f, 1200));
        await r.continue().catch(() => {});
      });
      const tone = field('sections.0.value.tone').locator('select');
      await tone.selectOption('dark');
      await page.waitForTimeout(700);
      await tone.selectOption('light');
      await field('sections.0.value.align').locator('select').selectOption('center');
      await frame().locator('[data-ms-section="0"][data-align="center"]').waitFor();
      await page.waitForTimeout(1500);
      assert.equal(await section(0).getAttribute('data-tone'), 'light');
    });

    test('a page that cannot be drawn, and a server that does not answer: the page stays, nothing is lost, Save works', async () => {
      await reset();
      await open('home', 0);
      await field('sections.0.value.heading').locator('input, textarea').first().fill('BREAK THE PAGE');
      await field('sections.0.value.tone').locator('select').selectOption('dark');
      await page.waitForResponse((r) => r.url().endsWith('/draw') && r.status() === 422);
      await page.waitForTimeout(300);
      assert.equal(await section(0).getAttribute('data-tone'), 'light');
      assert.equal(await section(0).locator('h2').textContent(), 'BREAK THE PAGE', 'what was typed shows as ever');
      assert.equal(await frame().locator('vite-error-overlay').count(), 0);
      await page.route('**/draw', (r) => r.abort());
      await field('sections.0.value.heading').locator('input, textarea').first().fill('Hello');
      await field('sections.0.value.align').locator('select').selectOption('center');
      await page.waitForTimeout(800);
      assert.equal(await section(0).getAttribute('data-align'), 'left');
      assert.equal(await page.locator('.ms-banner:visible').count(), 0, 'no error is shown for it');
      await save();
      const v = s.site.json(HOME).sections[0].value;
      assert.deepEqual([v.heading, v.tone, v.align], ['Hello', 'dark', 'center']);
      await frame().locator('[data-ms-section="0"][data-tone="dark"][data-align="center"]').waitFor({ timeout: 30_000 });
    });

    test('a site page that did not ask for it: asked once, the page shows the change after the save, as before', async () => {
      await reset();
      await open('plain', 0);
      const tone = field('sections.0.value.heading').locator('input, textarea').first();
      await tone.waitFor();
      await page.locator('.msp-sec[data-index="0"]').hover();
      await page.getByRole('button', { name: /Move or change “.*Plain page.*”/ }).click();
      await page.getByRole('menuitem', { name: /Duplicate/ }).click();
      await page.waitForTimeout(1500);
      assert.deepEqual(draws, [[]]);
      assert.equal(await frame().locator('[data-ms-section]').count(), 1);
      // the page is not left waiting for a drawing that does not come
      await typeAtEnd(section(0).locator('h2'), ' still');
      await section(0).click({ position: { x: 5, y: 5 } });
      await save();
      await section(1).waitFor({ timeout: 30_000 });
      const after = s.site.json('src/content/pages/plain.json').sections.map((x) => x.value.heading);
      assert.equal(after.length, 2);
      assert.equal(after[0], `${after[1]} still`);
    });
  });
}
