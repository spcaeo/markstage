// Every pattern the forms work adds, run against input built to make a pattern slow (long runs of what it repeats, near
// misses at the very end, nested repeats). Each must answer in a fraction of a second: these are reachable from a public
// form with no sign-in. (The SVG and Office patterns have their own timing tests in media-svg.test.mjs and
// forms-files.test.mjs.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileBase, dispositionOf, sniffFile, sizeWords } from '../src/forms/files.mjs';
import { boundaryOf, parseMultipart } from '../src/forms/multipart.mjs';
import { parsePhone, phoneOf } from '../src/forms/phone.mjs';
import { checkHuman } from '../src/forms/human.mjs';

const SLOW = 400;
const time = (fn) => {
  const t0 = process.hrtime.bigint();
  try {
    fn();
  } catch {
    // a refusal is fine: only the time matters
  }
  return Number(process.hrtime.bigint() - t0) / 1e6;
};
const under = (what, fn) => {
  const ms = time(fn);
  assert.ok(ms < SLOW, `${what}: ${Math.round(ms)} ms`);
};

test('file names: long runs of dots, spaces, separators, extensions and control characters', () => {
  for (const [what, name] of Object.entries({
    spaces: `a${' '.repeat(500_000)}b`,
    'spaces then end': `a${' '.repeat(500_000)}`,
    dots: `a${'.'.repeat(500_000)}b`,
    'dots and spaces': `${'. '.repeat(250_000)}x`,
    'a dot and many letters': `${'a'.repeat(500_000)}.`,
    'many extensions': 'a.b'.repeat(200_000),
    separators: '/\\'.repeat(250_000),
    'control and direction characters': '‮\u0000​'.repeat(150_000),
    'reserved characters': '<>:"|?*`$%;&'.repeat(40_000),
  })) {
    under(what, () => fileBase(name));
    under(`${what} (header)`, () => dispositionOf(`${fileBase(name)}.pdf`));
  }
});

test('multipart: a long boundary, a header of one parameter repeated, a name with many escapes, bodies of near-boundaries', () => {
  under('boundary', () => boundaryOf(`multipart/form-data; ${'boundary='.repeat(20_000)}`));
  under('boundary spaces', () => boundaryOf(`multipart/form-data;${' '.repeat(100_000)}boundary=`));
  under('boundary quotes', () => boundaryOf(`multipart/form-data; boundary="${'a'.repeat(100_000)}`));
  under('other type', () => boundaryOf(`${'multipart/form-data;'.repeat(10_000)}`));
  const B = 'bnd';
  for (const dispo of [`form-data; name="${'\\"'.repeat(30_000)}`, `form-data; ${'name="a"; '.repeat(10_000)}`, `form-data; name=${'"'.repeat(60_000)}`, `form-data${' '.repeat(60_000)};name=a`, `form-data; name="a"; filename="${'\\'.repeat(60_000)}`]) {
    under('header', () => parseMultipart(Buffer.from(`--${B}\r\nContent-Disposition: ${dispo}\r\n\r\nx\r\n--${B}--\r\n`), B, { maxHeaderBytes: 1_000_000 }));
  }
  under('body of near boundaries', () => parseMultipart(Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="a"\r\n\r\n${`\r\n--bn`.repeat(300_000)}\r\n--${B}--\r\n`), B));
  under('body of boundaries', () => parseMultipart(Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="a"\r\n\r\n${`\r\n--${B}x`.repeat(300_000)}`), B));
  under('many empty parts', () => parseMultipart(Buffer.from(`${`--${B}\r\nContent-Disposition: form-data; name="a"\r\n\r\n\r\n`.repeat(30_000)}--${B}--`), B, { maxParts: 100_000 }));
});

test('phone numbers: 64 KB of digits, separators, plus signs, brackets, and near-numbers', () => {
  const f = { key: 'p', label: 'Phone', required: false, countryField: 'c' };
  for (const [what, v] of Object.entries({
    digits: '+1' + '1'.repeat(65_000),
    'digits then a letter': `+1${'1'.repeat(65_000)}x`,
    separators: `+1${' -.()'.repeat(13_000)}`,
    pluses: '+'.repeat(65_000),
    'zero prefix': '0'.repeat(65_000),
    'trunk zero': `+44 ${'(0)'.repeat(20_000)}`,
    'spaces then a plus': `${' '.repeat(65_000)}+1`,
    'a near-number': `${'1 '.repeat(30_000)}x`,
  })) {
    under(what, () => parsePhone(v));
    under(`${what} (field)`, () => phoneOf(f, v, 'C'.repeat(60_000)));
  }
});

test('the human check: an answer of 60 KB of one character, and a pass of the longest size', async () => {
  const env = { H_SECRET: 'x'.repeat(20) };
  const fetchImpl = async () => new Response(`{"success":false,"error-codes":["${'x'.repeat(60_000)}"]}`);
  const t0 = process.hrtime.bigint();
  const r = await checkHuman({ kind: 'hcaptcha', siteKey: '10000000-ffff-ffff-ffff-000000000001', env: 'H', field: 'h' }, 'p'.repeat(4000), { env, fetchImpl, hosts: ['a.example'] });
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < SLOW);
  assert.equal(r.verdict, 'bot');
});

test('file kinds and sizes: text of one repeated character and a header-like run', () => {
  for (const text of ['<'.repeat(100_000), ' '.repeat(100_000) + '<', '#!'.repeat(50_000), '﻿'.repeat(50_000), 'a'.repeat(5_000_000)]) under(text.slice(0, 6), () => sniffFile(Buffer.from(text)));
  under('sizeWords', () => sizeWords(2 ** 40));
});
