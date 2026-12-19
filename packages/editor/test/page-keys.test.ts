// The keys the page passes up to the editor when it has the keyboard (src/pages/keys.ts, public issue 33): undo,
// redo, the search and the guide; never a key meant for a form field on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorKey, isPageKey, onPageControl } from '../src/pages/keys.ts';

const press = (key: string, o: Partial<KeyboardEvent> = {}) => editorKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o } as KeyboardEvent);

test('undo and redo: ⌘Z, ⇧⌘Z (any case), Ctrl+Z, Ctrl+Y', () => {
  assert.equal(press('z', { metaKey: true }), 'z');
  assert.equal(press('Z', { metaKey: true, shiftKey: true }), 'z');
  assert.equal(press('z', { ctrlKey: true }), 'z');
  assert.equal(press('y', { ctrlKey: true }), 'y');
});

test('⌘Y is not redo (it is Ctrl+Y only), and a key with Alt is not ours', () => {
  assert.equal(press('y', { metaKey: true }), null);
  assert.equal(press('z', { metaKey: true, altKey: true }), null);
  assert.equal(press('k', { ctrlKey: true, altKey: true }), null);
});

test('⌘K and ? are passed up; a bare letter, ⌘S and ⌘C are not', () => {
  assert.equal(press('k', { metaKey: true }), 'k');
  assert.equal(press('?', { shiftKey: true }), '?');
  assert.equal(press('?', { metaKey: true }), null);
  assert.equal(press('z'), null);
  assert.equal(press('s', { metaKey: true }), null);
  assert.equal(press('c', { metaKey: true }), null);
});

test('the keys the editor takes from a page message', () => {
  for (const k of ['s', 'z', 'y', 'k', '?']) assert.equal(isPageKey(k), true, k);
  for (const k of ['a', 'Escape', '', 3, null, undefined]) assert.equal(isPageKey(k), false, String(k));
});

test('a control of the page itself keeps its own keys', () => {
  const closest = (hit: boolean) => ({ closest: (sel: string) => (hit && sel.includes('contenteditable') ? {} : null) }) as unknown as EventTarget;
  assert.equal(onPageControl(closest(true)), true);
  assert.equal(onPageControl(closest(false)), false);
  assert.equal(onPageControl(null), false);
});
