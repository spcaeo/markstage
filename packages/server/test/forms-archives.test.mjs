// Zips of documents and old Word and Excel files in a form's file field (src/forms/zip.mjs, src/forms/ole.mjs, sniffFile in
// src/forms/files.mjs; docs/API-INBOX.md "File upload"): what is taken, what is refused and why, the bounds that stop a
// zip bomb or a damaged file, and time that grows in step with the file. Every sample is made here, by hand.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { describe, test } from 'node:test';
import { AVAILABLE_KINDS, DEFAULT_ACCEPT, FILE_TYPES, PLANNED_KINDS, sniffFile as sniffAny } from '../src/forms/files.mjs';
import { oleOf } from '../src/forms/ole.mjs';
import { ZIP_LIMITS } from '../src/forms/zip.mjs';
import { formsOf } from '../src/forms/config.mjs';
import { SAMPLES, makeCompound, makeDoc, makeZip, record, wordParts } from './forms-files-support.mjs';

// (the readers are not reachable from a form yet, forms/files.mjs PLANNED_KINDS: these tests open them directly, by
// naming every kind, the archive and old Office kinds too)
const sniffFile = (b, o = {}) => sniffAny(b, { accept: Object.keys(FILE_TYPES), ...o });

const doc = (text = 'Our brief, in plain words.', extra = [], opts = {}) =>
  makeDoc(text, opts, [{ name: '\u0005SummaryInformation', data: Buffer.alloc(200) }, ...extra]);

const sheet = (kind) => {
  const d = Buffer.alloc(8);
  d[5] = kind;
  return record(0x0085, d);
};
const supbook = (own) => {
  const d = Buffer.alloc(own ? 4 : 12);
  d.writeUInt16LE(1, 0);
  d.writeUInt16LE(own ? 0x0401 : 7, 2);
  return record(0x01ae, d);
};
const xls = (...records) => makeCompound([{ name: 'Workbook', data: Buffer.concat([record(0x0809, Buffer.alloc(16)), ...records, record(0x000a)]) }]);

describe('old Word files (.doc)', () => {
  test('a plain one is a doc, whether its main stream is in the mini stream or in sectors', () => {
    assert.deepEqual(sniffFile(doc()), { type: 'doc' });
    assert.deepEqual(oleOf(makeDoc('small', { pad: 600 })), { type: 'doc' });
    assert.deepEqual(sniffFile(doc('x', [{ name: 'MsoDataStore', storage: true }])), { type: 'doc' }, 'the custom-data storage Word writes is plain');
  });

  test('macros, embedded or linked objects, and parts it cannot check are refused', () => {
    for (const [extra, why] of [
      [{ name: 'Macros', storage: true }, /macros or embedded objects/],
      [{ name: '_VBA_PROJECT', data: Buffer.alloc(10) }, /macros or embedded objects/],
      [{ name: 'ObjectPool', storage: true }, /macros or embedded objects/],
      [{ name: '\u0001Ole10Native', data: Buffer.alloc(10) }, /macros or embedded objects/],
      [{ name: '\u0001Ole', data: Buffer.alloc(20) }, /macros or embedded objects/],
      [{ name: 'Something', storage: true }, /a part Markstage cannot check/],
    ]) {
      const r = sniffFile(doc('x', [extra]));
      assert.equal(r.type, null, extra.name);
      assert.match(r.why, why);
    }
  });

  test('a DDE field is refused, in one-byte or two-byte text; DDE inside a word is not a field', () => {
    assert.match(sniffFile(doc('{ DDEAUTO c:\\\\windows\\\\system32\\\\cmd.exe "/k calc" }')).why, /DDE field/);
    assert.match(sniffFile(doc(' DDE "x" ', [], { utf16: true })).why, /DDE field/);
    assert.match(sniffFile(doc('ddeauto x')).why, /DDE field/, 'any case');
    assert.deepEqual(sniffFile(doc('ODDEST words, MIDDEN')), { type: 'doc' });
  });

  test('locked with a password, or fast saved: refused, it cannot be checked', () => {
    assert.match(sniffFile(doc('x', [], { flags: 0x0100 })).why, /password/);
    assert.match(sniffFile(doc('x', [], { flags: 0x0004 })).why, /fast saved/);
  });
});

describe('old Excel files (.xls)', () => {
  test('a plain workbook is an xls; its own SUPBOOK is plain', () => {
    assert.deepEqual(sniffFile(xls(sheet(0), sheet(2), supbook(true))), { type: 'xls' });
  });
  test('an Excel 4 macro sheet, a VBA module, a link to another workbook, a password: refused', () => {
    assert.match(sniffFile(xls(sheet(1))).why, /macros/);
    assert.match(sniffFile(xls(sheet(6))).why, /macros/);
    assert.match(sniffFile(xls(supbook(false))).why, /links to another file/);
    assert.match(sniffFile(xls(record(0x002f, Buffer.alloc(6)))).why, /password/);
    assert.match(sniffFile(makeCompound([{ name: 'Workbook', data: Buffer.alloc(100) }, { name: '_VBA_PROJECT_CUR', storage: true }])).why, /macros/);
    assert.match(sniffFile(makeCompound([{ name: 'Workbook', data: Buffer.alloc(100) }, { name: 'MBD00A1B2C3', storage: true }])).why, /embedded objects/);
  });
});

describe('other compound files and damaged ones', () => {
  test('an old PowerPoint file, or one with no document in it, is refused', () => {
    assert.match(sniffFile(makeCompound([{ name: 'PowerPoint Document', data: Buffer.alloc(100) }])).why, /old Office file of a kind/);
    assert.match(sniffFile(makeCompound([])).why, /old Office file of a kind/);
  });
  test('a loop in a sector chain, a cut-off file, a wrong header: refused at once, never a hang', () => {
    const looped = makeCompound([{ name: 'WordDocument', data: wordParts('x', { pad: 8192 }).word }], { tweak: (fat) => (fat[fat.indexOf(0xfffffffe)] = 0) });
    assert.equal(oleOf(looped).type, null);
    const whole = doc();
    assert.equal(oleOf(whole.subarray(0, 1500)).type, null);
    const bad = Buffer.from(whole);
    bad.writeUInt16LE(7, 0x1e);
    assert.match(oleOf(bad).why, /damaged/);
    assert.match(oleOf(Buffer.concat([whole.subarray(0, 8), Buffer.alloc(100)])).why, /not a document|damaged/);
  });
  test('not available yet: a form cannot name the archive and old Office kinds, in plain words', () => {
    for (const k of ['doc', 'xls', 'zip']) {
      assert.ok(FILE_TYPES[k], k);
      assert.ok(!DEFAULT_ACCEPT.includes(k) && !AVAILABLE_KINDS.includes(k), `${k} is not available`);
    }
    const fail = (m) => {
      throw new Error(m);
    };
    for (const k of PLANNED_KINDS) {
      assert.throws(() => formsOf({ brief: { fields: { file: { type: 'file', accept: ['pdf', k] } } } }, fail), /not available yet: archives and old Office files come in a later release/, k);
    }
    const forms = formsOf({ brief: { fields: { file: { type: 'file', accept: ['pdf', 'docx'] } } } }, fail);
    assert.deepEqual(forms.brief.fields.find((f) => f.key === 'file').accept, ['pdf', 'docx']);
  });

  test('a public form never opens the readers: a zip or an old Office file outside the field’s list is refused before any parsing', () => {
    // a zip that would hang the old Office reader, and a zip that would be taken as a zip: neither is opened
    const loop = makeCompound([{ name: 'WordDocument', data: Buffer.alloc(8192) }], { tweak: (fat) => (fat[fat.indexOf(0xfffffffe)] = 0) });
    assert.deepEqual(sniffAny(loop), { type: null, why: 'it is an old Office file, which this form does not take' });
    assert.deepEqual(sniffAny(SAMPLES.doc()), { type: null, why: 'it is an old Office file, which this form does not take' });
    assert.deepEqual(sniffAny(makeZip({ 'a.txt': Buffer.from('hi') })), { type: null, why: 'it is an archive, not a document' });
    assert.deepEqual(sniffAny(makeZip({ 'a.txt': Buffer.from('hi') }), { accept: ['pdf'] }), { type: null, why: 'its kind is not one this form takes' });
    // an Office document still is one, on a field that takes it
    assert.deepEqual(sniffAny(SAMPLES.docx()), { type: 'docx' });
    assert.deepEqual(sniffAny(SAMPLES.docx(), { accept: ['pdf', 'docx'] }), { type: 'docx' });
  });
});

describe('zips of documents', () => {
  const plain = () => makeZip({ 'brief/': Buffer.alloc(0), 'brief/plan.pdf': SAMPLES.pdf(), 'brief/notes.docx': SAMPLES.docx(), 'brief/logo.png': SAMPLES.png(), 'read me.txt': SAMPLES.txt(), 'old.doc': doc() });
  test('a zip whose every file is a kind Markstage takes is a zip', () => {
    assert.deepEqual(sniffFile(plain()), { type: 'zip' });
  });

  test('a program, a page, a script or a macro document inside: refused, naming the file', () => {
    const cases = {
      'setup.exe': Buffer.concat([Buffer.from('MZ\x90\0\x03\0\0\0'), Buffer.alloc(64)]),
      'page.html': Buffer.from('<html><script>alert(1)</script></html>'),
      'run.sh': Buffer.from('#!/bin/sh\nrm -rf ~\n'),
      'pic.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>'),
      'macro.docx': makeZip({ '[Content_Types].xml': Buffer.from('<x/>'), 'word/document.xml': Buffer.from('<x/>'), 'word/vbaProject.bin': Buffer.alloc(10) }),
      'macro.doc': doc('x', [{ name: 'Macros', storage: true }]),
    };
    for (const [name, bytes] of Object.entries(cases)) {
      const r = sniffFile(makeZip({ 'ok.pdf': SAMPLES.pdf(), [name]: bytes }));
      assert.equal(r.type, null, name);
      assert.ok(r.why.startsWith(`${name} in it is refused`), `${name}: ${r.why}`);
    }
  });

  test('an archive inside the archive is refused (zip, gzip, 7z, rar)', () => {
    for (const inner of [makeZip({ 'a.txt': Buffer.from('a') }), zlib.gzipSync('x'), Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]), Buffer.from('Rar!\x1a\x07\0')]) {
      assert.match(sniffFile(makeZip({ 'inner.bin': inner })).why, /archive inside the archive/);
    }
    assert.match(sniffFile(zlib.gzipSync('x')).why, /archive of a kind this form does not take/);
  });

  test('names that are not safe to unpack are refused', () => {
    for (const name of ['../evil.txt', 'a/../../evil.txt', '/etc/x.txt', 'a\\b.txt', 'C:x.txt', 'a\u202etxt.exe', 'a\u0000.txt', `${'d/'.repeat(40)}x.txt`, `${'n'.repeat(300)}.txt`]) {
      assert.match(sniffFile(makeZip({ [name]: Buffer.from('hi') })).why, /not safe to unpack/, JSON.stringify(name));
    }
  });

  test('two files of one name, a password, a local header naming another file: refused', () => {
    assert.match(sniffFile(makeZip({ 'a.txt': Buffer.from('1'), 'A.TXT': Buffer.from('2') })).why, /same name/);
    const locked = makeZip({ 'a.txt': Buffer.from('hello') });
    const cd = locked.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    locked.writeUInt16LE(1, cd + 8);
    assert.match(sniffFile(locked).why, /password/);
    const other = makeZip({ 'a.txt': Buffer.from('hello') });
    other[30] = 'b'.charCodeAt(0);
    assert.match(sniffFile(other).why, /damaged/);
  });

  test('zip bombs: packed too tightly, more than it declares, more than 100 MB in all, too many files', () => {
    assert.match(sniffFile(makeZip({ 'zeros.txt': Buffer.alloc(5 * 1024 * 1024, 0x41) })).why, /zip bomb/);
    // an entry that unpacks to more than it says
    const liar = makeZip({ 'a.txt': Buffer.alloc(5000, 0x41) });
    const cd = liar.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    liar.writeUInt32LE(100, cd + 24);
    assert.match(sniffFile(liar).why, /cannot be unpacked plainly/);
    const big = makeZip({ 'a.txt': Buffer.from('a') });
    const cd2 = big.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    big.writeUInt32LE(ZIP_LIMITS.unpacked + 1, cd2 + 24);
    assert.match(sniffFile(big).why, /more than 100 MB/);
    const many = Object.fromEntries(Array.from({ length: ZIP_LIMITS.entries + 1 }, (_, i) => [`f${i}.txt`, Buffer.from('x')]));
    assert.match(sniffFile(makeZip(many)).why, /more than 1000 files/);
  });

  test('a Mac’s own metadata is let through only when it is that metadata', () => {
    const apple = Buffer.concat([Buffer.from([0, 5, 22, 7]), Buffer.alloc(80)]);
    const store = Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('Bud1'), Buffer.alloc(40)]);
    assert.deepEqual(sniffFile(makeZip({ 'a.pdf': SAMPLES.pdf(), '__MACOSX/': Buffer.alloc(0), '__MACOSX/._a.pdf': apple, '.DS_Store': store })), { type: 'zip' });
    assert.match(sniffFile(makeZip({ '__MACOSX/._a.pdf': Buffer.from('MZ\0\0') })).why, /not what its name says/);
  });
});

describe('time grows in step with the file', () => {
  const time = (f) => {
    const t = performance.now();
    f();
    return performance.now() - t;
  };
  // the best of three runs of each, measured in this run (a busy machine slows both); a big file read in under 30 ms
  // cannot be one whose time grows with the square of its size, so it passes whatever the ratio
  const ratio = (make, small, big) => {
    const [a, b] = [make(small), make(big)];
    sniffFile(a);
    sniffFile(b);
    const best = (x) => Math.min(...Array.from({ length: 3 }, () => time(() => sniffFile(x))));
    const ta = Math.max(best(a), 0.5);
    const tb = best(b);
    return tb < 30 ? Math.min(tb / ta, 1) : tb / ta;
  };
  test('a zip of many files', () => {
    const r = ratio((n) => makeZip(Object.fromEntries(Array.from({ length: n }, (_, i) => [`d/f${i}.txt`, Buffer.from(`file ${i}`)]))), 200, 800);
    assert.ok(r < 10, `4x the files took ${r.toFixed(1)}x the time`);
  });
  test('a long Word text, and many directory entries', () => {
    const r1 = ratio((n) => doc('D D E '.repeat(n)), 20_000, 80_000);
    assert.ok(r1 < 10, `4x the text took ${r1.toFixed(1)}x the time`);
    const r2 = ratio((n) => makeCompound([{ name: 'WordDocument', data: wordParts('x').word }, { name: '1Table', data: wordParts('x').table }, ...Array.from({ length: n }, (_, i) => ({ name: `s${i}`, data: Buffer.alloc(10) }))]), 500, 2000);
    assert.ok(r2 < 10, `4x the entries took ${r2.toFixed(1)}x the time`);
  });
});
