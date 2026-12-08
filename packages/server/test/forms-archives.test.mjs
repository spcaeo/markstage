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
import { SAMPLES, appleDouble, makeCompound, makeDoc, makeZip, record, wordParts } from './forms-files-support.mjs';

// (the readers are reached only when a field names their kinds: these tests open them by naming every kind)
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
  test('a form takes zips and old Word and Excel files only when it names them; old PowerPoint files are not available yet', () => {
    for (const k of ['doc', 'xls', 'zip']) {
      assert.ok(FILE_TYPES[k], k);
      assert.ok(!DEFAULT_ACCEPT.includes(k) && AVAILABLE_KINDS.includes(k), `${k} is available, never by default`);
    }
    const fail = (m) => {
      throw new Error(m);
    };
    for (const k of PLANNED_KINDS) {
      assert.throws(() => formsOf({ brief: { fields: { file: { type: 'file', accept: ['pdf', k] } } } }, fail), /not available yet: old PowerPoint files \(\.ppt\) come in a later release/, k);
    }
    const forms = formsOf({ brief: { fields: { file: { type: 'file', accept: ['pdf', 'docx', 'zip', 'doc', 'xls'] } } } }, fail);
    assert.deepEqual(forms.brief.fields.find((f) => f.key === 'file').accept, ['pdf', 'docx', 'zip', 'doc', 'xls']);
  });

  test('a form that does not name them never opens the readers: a zip or an old Office file outside the field’s list is refused before any parsing', () => {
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
    assert.match(sniffFile(liar).why, /damaged/, 'the local header says otherwise');
    liar.writeUInt32LE(100, 22);
    assert.match(sniffFile(liar).why, /cannot be unpacked plainly/, 'both say 100');
    const big = makeZip({ 'a.txt': Buffer.from('a') });
    const cd2 = big.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    big.writeUInt32LE(ZIP_LIMITS.unpacked + 1, cd2 + 24);
    big.writeUInt32LE(ZIP_LIMITS.unpacked + 1, 22);
    assert.match(sniffFile(big).why, /more than 100 MB/);
    const many = Object.fromEntries(Array.from({ length: ZIP_LIMITS.entries + 1 }, (_, i) => [`f${i}.txt`, Buffer.from('x')]));
    assert.match(sniffFile(makeZip(many)).why, /more than 1000 files/);
  });

  test('a Mac’s own metadata is let through only when it is that metadata', () => {
    const apple = appleDouble();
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

describe('review round 2: a zip laid out plainly, safe extra fields, Mac metadata of its own entries, folded names', () => {
  const pdf = SAMPLES.pdf();
  const CEN = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  const EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  /** The zip with its first directory record removed (its local entry stays where it is, listed nowhere). */
  const dropFirstListed = (z) => {
    const cd = z.indexOf(CEN);
    const len = 46 + z.readUInt16LE(cd + 28) + z.readUInt16LE(cd + 30) + z.readUInt16LE(cd + 32);
    const out = Buffer.concat([z.subarray(0, cd), z.subarray(cd + len)]);
    const end = out.lastIndexOf(EOCD);
    out.writeUInt16LE(out.readUInt16LE(end + 8) - 1, end + 8);
    out.writeUInt16LE(out.readUInt16LE(end + 10) - 1, end + 10);
    out.writeUInt32LE(out.readUInt32LE(end + 12) - len, end + 12);
    return out;
  };

  test('threat: a file hidden from the directory, inside another entry, or around the zip is refused', () => {
    assert.deepEqual(sniffFile(makeZip({ 'a.pdf': pdf, 'notes.txt': Buffer.from('hi') })), { type: 'zip' });
    // (a) a local entry at the start the directory does not list: a Mac unzipper unpacks it
    assert.match(sniffFile(dropFirstListed(makeZip({ 'evil.cmd': Buffer.from('calc'), 'notes.txt': Buffer.from('hi') }))).why, /not laid out as a plain zip/);
    // (b) the local header says 5 bytes, the directory more: what follows is another entry to a streaming unzipper
    const inside = makeZip({ 'a.pdf': pdf });
    inside.writeUInt32LE(5, 18);
    assert.match(sniffFile(inside).why, /damaged/);
    // bytes before the first entry, or after the end record
    const z = makeZip({ 'a.pdf': pdf });
    assert.equal(sniffFile(Buffer.concat([z, Buffer.from('tail')])).type, null, 'after the end');
    const shifted = makeZip({ 'a.pdf': pdf });
    assert.equal(sniffFile(Buffer.concat([Buffer.from('MZ head '), shifted])).type, null, 'before the start');
  });

  /** One entry zipped by hand: `data` is the packed bytes as written, `descriptor` the bytes after them (or none). */
  const handZip = (name, { method = 8, packed, plain, flags = 0, localSizes = true, descriptor = Buffer.alloc(0) }) => {
    const n = Buffer.from(name);
    const crc = zlib.crc32(plain) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(method, 8);
    if (localSizes) {
      head.writeUInt32LE(crc, 14);
      head.writeUInt32LE(packed.length, 18);
      head.writeUInt32LE(plain.length, 22);
    }
    head.writeUInt16LE(n.length, 26);
    const local = Buffer.concat([head, n, packed, descriptor]);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(flags, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(plain.length, 24);
    c.writeUInt16LE(n.length, 28);
    const cen = Buffer.concat([c, n]);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(cen.length, 12);
    end.writeUInt32LE(local.length, 16);
    return Buffer.concat([local, cen, end]);
  };
  const desc = (plain, packed, sig = true) => {
    const d = Buffer.alloc(12);
    d.writeUInt32LE(zlib.crc32(plain) >>> 0, 0);
    d.writeUInt32LE(packed.length, 4);
    d.writeUInt32LE(plain.length, 8);
    return sig ? Buffer.concat([Buffer.from([0x50, 0x4b, 0x07, 0x08]), d]) : d;
  };

  test('sizes after the data, as a Mac writes them, are read and checked; stored data with them is refused', () => {
    const plain = Buffer.from('our notes, in plain words\n');
    const packed = zlib.deflateRawSync(plain);
    assert.deepEqual(sniffFile(handZip('n.txt', { packed, plain, flags: 8, localSizes: false, descriptor: desc(plain, packed) })), { type: 'zip' }, 'with its signature');
    assert.deepEqual(sniffFile(handZip('n.txt', { packed, plain, flags: 8, localSizes: false, descriptor: desc(plain, packed, false) })), { type: 'zip' }, 'without');
    const wrong = desc(plain, packed);
    wrong.writeUInt32LE(1, 12);
    assert.match(sniffFile(handZip('n.txt', { packed, plain, flags: 8, localSizes: false, descriptor: wrong })).why, /damaged/, 'a descriptor that disagrees');
    assert.match(sniffFile(handZip('n.txt', { method: 0, packed: plain, plain, flags: 8, localSizes: false, descriptor: desc(plain, plain) })).why, /sizes after stored data/);
  });

  test('threat: packed data that ends before its size (the rest read as another entry by a streaming unzipper) is refused', () => {
    const plain = Buffer.from('hi');
    const hidden = makeZip({ 'evil.cmd': Buffer.from('calc') }).subarray(0, 60);
    const packed = Buffer.concat([zlib.deflateRawSync(plain), hidden]);
    assert.match(sniffFile(handZip('n.txt', { packed, plain })).why, /cannot be unpacked plainly/);
  });

  test('threat: a wrong CRC, or local and directory flags that differ, are refused', () => {
    const crc = makeZip({ 'a.pdf': pdf });
    crc.writeUInt32LE((crc.readUInt32LE(14) ^ 1) >>> 0, 14);
    const cd2 = crc.indexOf(CEN);
    crc.writeUInt32LE((crc.readUInt32LE(cd2 + 16) ^ 1) >>> 0, cd2 + 16);
    assert.match(sniffFile(crc).why, /cannot be unpacked plainly/);
    const flags = makeZip({ 'a.pdf': pdf });
    flags.writeUInt16LE(0x800, 6);
    assert.match(sniffFile(flags).why, /damaged/);
  });

  test('threat: only the extra fields that keep times and owners: a link (0x6c78, 0x000d), a name (0x7075) or sizes (0x0001) are refused', () => {
    const field = (bytes) => bytes;
    assert.deepEqual(sniffFile(makeZip({ 'a.pdf': { data: pdf, extra: { 0x5455: field(Buffer.alloc(5)) }, localExtra: { 0x5455: Buffer.alloc(5), 0x7875: Buffer.from([1, 4, 0, 0, 0, 0, 4, 0, 0, 0, 0]) } } })), { type: 'zip' });
    for (const id of [0x6c78, 0x000d, 0x7075, 0x6375, 0x0001, 0x9901]) {
      assert.match(sniffFile(makeZip({ 'a.txt': { data: Buffer.from('hi'), localExtra: { [id]: Buffer.alloc(8) } } })).why, /extra fields/, id.toString(16));
    }
  });

  test('threat: Mac metadata only for an entry the zip holds (no __MACOSX/._run.cmd of its own)', () => {
    const apple = appleDouble({ attrs: ['com.apple.quarantine', 'com.apple.metadata:kMDItemWhereFroms'] });
    for (const name of ['__MACOSX/._run.cmd', '__MACOSX/._invoice.pdf.hta', '__MACOSX/brief/._open.html']) {
      assert.match(sniffFile(makeZip({ 'a.pdf': pdf, [name]: apple })).why, /not what its name says/, name);
    }
    assert.deepEqual(sniffFile(makeZip({ 'docs/': Buffer.alloc(0), 'docs/a.pdf': pdf, '__MACOSX/': Buffer.alloc(0), '__MACOSX/._docs': apple, '__MACOSX/docs/._a.pdf': apple })), { type: 'zip' }, 'a folder and a file in it');
  });

  test('threat: names that fold together on a disk, and full-width slashes and device names, are refused', () => {
    // (names written as UTF-8, with the zip's UTF-8 flag in every local header and directory record)
    const makeZip8 = (files) => {
      const z = makeZip(files);
      for (const sig of [[0x50, 0x4b, 0x03, 0x04, 6], [0x50, 0x4b, 0x01, 0x02, 8]]) {
        const b = Buffer.from(sig.slice(0, 4));
        for (let i = z.indexOf(b); i >= 0; i = z.indexOf(b, i + 1)) z.writeUInt16LE(0x800, i + sig[4]);
      }
      return z;
    };
    for (const [a, b] of [['ſ.txt', 's.txt'], ['ﬁle.txt', 'file.txt'], ['Ａ.txt', 'a.txt']]) {
      assert.match(sniffFile(makeZip8({ [a]: Buffer.from('1'), [b]: Buffer.from('2') })).why, /same name/, a);
    }
    for (const name of ['a＼b.txt', '..／x.txt', 'ＣＯＮ.txt']) {
      assert.match(sniffFile(makeZip8({ [name]: Buffer.from('x') })).why, /not safe to unpack/, name);
    }
  });

  test('threat: Mac metadata that sets how a file opens (an "open with", a type and creator, a resource fork) is refused; a download\'s is taken', () => {
    const zip = (meta) => makeZip({ 'd/': Buffer.alloc(0), 'd/invoice.txt': Buffer.from('notes'), '__MACOSX/': Buffer.alloc(0), '__MACOSX/d/': Buffer.alloc(0), '__MACOSX/d/._invoice.txt': meta });
    assert.deepEqual(sniffFile(zip(appleDouble({ attrs: ['com.apple.quarantine', 'com.apple.provenance', 'com.apple.metadata:kMDItemWhereFroms'], flags: 0x0100 }))), { type: 'zip' }, 'a downloaded file');
    for (const [what, meta] of [
      ['open with', appleDouble({ attrs: ['com.apple.provenance', 'com.apple.LaunchServices.OpenWith'] })],
      ['another attribute', appleDouble({ attrs: ['com.example.anything'] })],
      ['type and creator', appleDouble({ type: 'APPL', creator: 'aplt' })],
      ['an alias flag', appleDouble({ flags: 0x8000 })],
      ['a resource fork', appleDouble({ fork: 64 })],
      ['cut short', appleDouble().subarray(0, 60)],
    ]) assert.match(sniffFile(zip(meta)).why, /not what its name says/, what);
  });

  test('threat: a file with a Unix run bit is refused (unpacked, it stays a program that can run); a folder\'s are fine', () => {
    const z = makeZip({ 'd/': Buffer.alloc(0), 'd/notes.txt': Buffer.from('notes') });
    const mark = (name, mode) => {
      const sig = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
      for (let i = z.indexOf(sig); i >= 0; i = z.indexOf(sig, i + 1)) {
        if (z.toString('utf8', i + 46, i + 46 + z.readUInt16LE(i + 28)) === name) z.writeUInt32LE((mode << 16) >>> 0, i + 38);
      }
    };
    mark('d/', 0o040755);
    mark('d/notes.txt', 0o100644);
    assert.deepEqual(sniffFile(z), { type: 'zip' });
    mark('d/notes.txt', 0o100755);
    assert.match(sniffFile(z).why, /marked as a program that can run/);
  });
});

