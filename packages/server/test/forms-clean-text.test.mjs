// cleanText runs on every posted value before its length is checked (the honeypot first), so it must be linear in
// whatever a visitor sends. The old patterns (`\s*\n\s*` and `[ \t]+$` with the m flag) started over at every space
// of a long run: 60 000 spaces in a 60 KB post held the server for about 10 seconds.
//   node --test packages/server/test/forms-clean-text.test.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanText } from '../src/forms/submit.mjs';

// the old version, kept here only to show the new one gives the same text
const before = (v, multiline = false) => {
  let s = String(v ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  s = s.replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '');
  if (!multiline) s = s.replace(/\s*\n\s*/g, ' ');
  return s.replace(/[ \t]+$/gm, '').trim();
};

const ms = (fn) => {
  const t0 = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - t0) / 1e6;
};

describe('cleanText', () => {
  test('gives the same text as before, for 20 000 random short values, one line and long text', () => {
    const parts = [' ', '\t', '\n', '\r', '\r\n', 'a', 'b', ' x ', ' ', ' ', ' ', '​', '\u0000', '　', 'é', '﻿', '\v', '\f'];
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    for (let i = 0; i < 20_000; i++) {
      let v = '';
      for (let k = rnd(12); k > 0; k--) v += parts[rnd(parts.length)];
      for (const multi of [false, true]) assert.equal(cleanText(v, multi), before(v, multi), JSON.stringify([v, multi]));
    }
  });

  test('threat: a long run of combining marks (which NFC reorders in time that grows with the square of the run) is cut to 30', () => {
    const v = `a${'\u0301'.repeat(15_000)}${'\u0316'.repeat(15_000)}b`;
    for (const multi of [false, true]) assert.ok(ms(() => cleanText(v, multi)) < 200, `multi=${multi}`);
    const big = `a${'\u0301'.repeat(400_000)}b`;
    assert.ok(ms(() => cleanText(big)) < 1000);
    assert.equal([...cleanText(big)].length, 31); // a + 30 marks + b, with the first mark joined into á
    // real text with a few marks is untouched (é written as e and a mark becomes one character)
    assert.equal(cleanText('Cafe\u0301 and nai\u0308ve'), 'Café and naïve');
  });

  test('threat: a long run of spaces or tabs, inside a line or around line breaks, is cleaned in a fraction of a second', () => {
    const N = 1_000_000;
    for (const v of [`a${' '.repeat(N)}b`, `a${'\t'.repeat(N)}b`, `a${' '.repeat(N)}\nb`, `a\n${' '.repeat(N)}b`, ' \n'.repeat(N / 2), `${' '.repeat(N)} x`]) {
      for (const multi of [false, true]) assert.ok(ms(() => cleanText(v, multi)) < 1000, `${JSON.stringify(v.slice(0, 4))} multi=${multi}`);
    }
  });
});
