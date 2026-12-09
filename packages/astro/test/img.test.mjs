// The picture rules of src/img.mjs (docs/CONFIG.md "Pictures that load first"), as plain data: what a picture's
// loading and fetchpriority are from its place on the page, the images.eager setting and its own `priority`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadingFor, pictureIndex } from '../src/img.mjs';

test('with no eager setting every picture is lazy, and priority still loads one first', () => {
  assert.deepEqual(loadingFor({ index: 0 }), { loading: 'lazy', decoding: 'async' });
  assert.deepEqual(loadingFor({ index: 0, eager: 0 }), { loading: 'lazy', decoding: 'async' });
  assert.deepEqual(loadingFor({ index: 5, priority: true }), { loading: 'eager', fetchpriority: 'high', decoding: 'async' });
});

test('the first N places are eager, the first of them with fetchpriority high', () => {
  assert.deepEqual(loadingFor({ index: 0, eager: 2 }), { loading: 'eager', fetchpriority: 'high', decoding: 'async' });
  assert.deepEqual(loadingFor({ index: 1, eager: 2 }), { loading: 'eager', decoding: 'async' });
  assert.deepEqual(loadingFor({ index: 2, eager: 2 }), { loading: 'lazy', decoding: 'async' });
});

test('priority false is lazy whatever its place', () => {
  assert.deepEqual(loadingFor({ index: 0, eager: 2, priority: false }), { loading: 'lazy', decoding: 'async' });
});

test('a page counts its pictures from 0, each page on its own', () => {
  const a = {};
  const b = {};
  assert.deepEqual([pictureIndex(a), pictureIndex(a), pictureIndex(b), pictureIndex(a)], [0, 1, 0, 2]);
  assert.equal(pictureIndex(undefined), Infinity, 'no page to count on: the picture stays lazy');
});
