// Which section of the page shown a section of the new drawing comes from (src/pages/draw.ts pairs): the sections that
// are the same stay the very same element, also when one was put in, moved or taken out beside one that changed. The
// rest of it needs a page and is tried in a browser: packages/server/e2e/panel-on-page.e2e.mjs.
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.') && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { pairs } = await import('../src/pages/draw.ts');

const from = (was: string, now: string) => pairs([...was], [...now]);

test('the same sections are the same elements; one that changed is drawn from where it stood', () => {
  assert.deepEqual(from('abc', 'abc'), [0, 1, 2]);
  assert.deepEqual(from('abc', 'aXc'), [0, 1, 2]);
  assert.deepEqual(from('abc', 'XYZ'), [0, 1, 2]);
});

test('moved: each one is found again, also when one of them changed', () => {
  assert.deepEqual(from('abc', 'cab'), [2, 0, 1]);
  assert.deepEqual(from('abc', 'cXb'), [2, 0, 1]);
});

test('put in and taken out: the others stay, a new one comes from none', () => {
  assert.deepEqual(from('abc', 'aNbc'), [0, -1, 1, 2]);
  assert.deepEqual(from('abc', 'bc'), [1, 2]);
  assert.deepEqual(from('abc', 'abcN'), [0, 1, 2, -1]);
  assert.deepEqual(from('', 'ab'), [-1, -1]);
});

test('two alike: each is used once', () => {
  assert.deepEqual(from('aa', 'aaa').filter((i) => i >= 0).sort(), [0, 1]);
  assert.deepEqual(from('aba', 'ab'), [0, 1]);
});
