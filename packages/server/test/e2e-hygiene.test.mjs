// Two habits that make the browser tests fail on one machine and pass on another, checked over every e2e file:
// - a bare page.goto('about:blank'): the browser aborts it when the editor is still moving (net::ERR_ABORTED), a
//   different test each run; visit.mjs's blank(page) tries again instead, and visit(page, url) does so for the
//   address opened right after it, which the browser can abort too;
// - Control+<key> for an editor shortcut: on a Mac the editor listens for ⌘, so Control+A does not select all and
//   Control+S does not save; ControlOrMeta+<key> is Ctrl elsewhere and ⌘ on a Mac.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '../e2e');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && !['support.mjs', 'visit.mjs'].includes(f));

/** `file:line  text` for every line of the e2e files that matches `re`. */
const hits = (re) =>
  files.flatMap((f) =>
    fs
      .readFileSync(path.join(dir, f), 'utf8')
      .split('\n')
      .flatMap((line, i) => (re.test(line) ? [`${f}:${i + 1}  ${line.trim()}`] : [])),
  );

test('e2e files reach about:blank through blank(page), never a bare goto', () => {
  assert.ok(files.length > 10, 'the e2e files are found');
  assert.deepEqual(hits(/goto\(\s*['"`]about:blank/), []);
});

test('e2e files open a page in a fresh tab through visit(page, url), never blank(page) and a goto after it', () => {
  const both = files.filter((f) => /blank\(page\);\s*await page\.goto\(/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(both, []);
});

test('e2e shortcuts use ControlOrMeta, so they work on a Mac too', () => {
  // Ctrl+Y (redo) is the one exception: the editor answers it only with Ctrl, on a Mac too (settings/undo-keys.ts)
  assert.deepEqual(hits(/press\(\s*['"`]Control\+(?!y['"`])/), []);
});

test('visit() opens the page again when the browser gave the visit up, and passes any other failure on', async () => {
  const { visit } = await import('../e2e/visit.mjs');
  const stand = (fails) => {
    const went = [];
    return { went, waitForTimeout: async () => {}, goto: async (url) => {
      went.push(url);
      if (url !== 'about:blank' && fails.length) throw new Error(fails.shift());
    } };
  };
  const once = stand(['page.goto: net::ERR_ABORTED at /x']);
  await visit(once, '/x');
  assert.deepEqual(once.went, ['about:blank', '/x', 'about:blank', '/x']);
  const always = stand(Array(9).fill('page.goto: net::ERR_ABORTED at /x'));
  await assert.rejects(visit(always, '/x'), /ERR_ABORTED/);
  for (const why of ['net::ERR_CONNECTION_REFUSED', 'Timeout 30000ms exceeded']) {
    const down = stand([why]);
    await assert.rejects(visit(down, '/x'), new RegExp(why.slice(0, 12)));
    assert.deepEqual(down.went, ['about:blank', '/x']);
  }
});
