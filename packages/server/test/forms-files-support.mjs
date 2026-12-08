// What the file-upload tests send: small real files of each accepted kind, and a multipart post to the site host.
import http from 'node:http';
import zlib from 'node:zlib';
import { makePng } from './helpers.mjs';
import { SITE } from './forms-support.mjs';

/**
 * A zip with these files (deflated), as an Office file is. A value is the bytes, or {data, extra, localExtra, attrs,
 * madeBy}: extra fields ({id: Buffer}) in the central directory and in the local header, the external attributes (a
 * Unix mode in the high 16 bits) and the "made by" version.
 */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const extraOf = (o = {}) => Buffer.concat(Object.entries(o).map(([id, b]) => {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(Number(id), 0);
    h.writeUInt16LE(b.length, 2);
    return Buffer.concat([h, b]);
  }));
  for (const [name, value] of Object.entries(files)) {
    const o = Buffer.isBuffer(value) ? { data: value } : value;
    const data = o.data;
    const packed = zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const cx = extraOf(o.extra);
    const lx = extraOf(o.localExtra);
    const crc = zlib.crc32(data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    head.writeUInt16LE(lx.length, 28);
    locals.push(head, n, lx, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(o.madeBy ?? 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt16LE(cx.length, 30);
    c.writeUInt32LE(o.attrs ?? 0, 38);
    c.writeUInt32LE(offset, 42);
    centrals.push(c, n, cx);
    offset += head.length + n.length + lx.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 3, 8);
  end.writeUInt16LE(centrals.length / 3, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const NOSTREAM = 0xffffffff;
const END = 0xfffffffe;
const FATSECT = 0xfffffffd;

/**
 * A compound file (an old Office file) of `entries` [{name, storage?, data?}] under the root: streams under 4096 bytes in
 * the mini stream, the rest in sectors of 512. `tweak(fat)` may change the FAT before it is written (a loop).
 */
export function makeCompound(entries, { tweak } = {}) {
  const S = 512;
  const sectors = []; // Buffers of 512
  const fat = [];
  const put = (buf) => {
    const first = sectors.length;
    const n = Math.max(1, Math.ceil(buf.length / S));
    for (let i = 0; i < n; i++) {
      const s = Buffer.alloc(S);
      buf.copy(s, 0, i * S, Math.min(buf.length, (i + 1) * S));
      sectors.push(s);
      fat.push(i === n - 1 ? END : first + i + 1);
    }
    return first;
  };
  // the mini stream and its FAT
  const miniParts = [];
  const miniFat = [];
  const placed = entries.map((e) => {
    if (e.storage) return { ...e, start: 0, size: 0 };
    const data = e.data ?? Buffer.alloc(0);
    if (data.length >= 4096) return { ...e, data, big: true };
    const first = miniFat.length;
    const n = Math.max(1, Math.ceil(data.length / 64));
    for (let i = 0; i < n; i++) {
      const m = Buffer.alloc(64);
      data.copy(m, 0, i * 64, Math.min(data.length, (i + 1) * 64));
      miniParts.push(m);
      miniFat.push(i === n - 1 ? END : first + i + 1);
    }
    return { ...e, data, start: first, size: data.length };
  });
  const miniStream = Buffer.concat(miniParts);
  const miniFatBuf = Buffer.alloc(Math.max(1, Math.ceil((miniFat.length * 4) / S)) * S, 0xff);
  miniFat.forEach((v, i) => miniFatBuf.writeUInt32LE(v, i * 4));
  const miniFatStart = miniFat.length ? put(miniFatBuf) : END;
  const miniStart = miniStream.length ? put(miniStream) : END;
  for (const e of placed) if (e.big) Object.assign(e, { start: put(e.data), size: e.data.length });
  // the directory: the root, then each entry, linked as right siblings
  const dir = Buffer.alloc(Math.ceil(((placed.length + 1) * 128) / S) * S);
  const writeEntry = (i, name, type, start, size, { child = NOSTREAM, right = NOSTREAM } = {}) => {
    const e = dir.subarray(i * 128, i * 128 + 128);
    const n = Buffer.from(`${name}\0`, 'utf16le');
    n.copy(e, 0);
    e.writeUInt16LE(n.length, 0x40);
    e[0x42] = type;
    e[0x43] = 1;
    e.writeUInt32LE(NOSTREAM, 0x44);
    e.writeUInt32LE(right, 0x48);
    e.writeUInt32LE(child, 0x4c);
    e.writeUInt32LE(start, 0x74);
    e.writeUInt32LE(size, 0x78);
  };
  writeEntry(0, 'Root Entry', 5, miniStart, miniStream.length, { child: placed.length ? 1 : NOSTREAM });
  placed.forEach((e, i) => writeEntry(i + 1, e.name, e.storage ? 1 : 2, e.start, e.size, { right: i + 2 <= placed.length ? i + 2 : NOSTREAM }));
  const dirStart = put(dir);
  // the FAT sectors themselves, at the end
  let fatCount = 1;
  while (fatCount * (S / 4) < sectors.length + fatCount) fatCount++;
  const fatFirst = sectors.length;
  for (let i = 0; i < fatCount; i++) {
    sectors.push(Buffer.alloc(S));
    fat.push(FATSECT);
  }
  tweak?.(fat);
  const fatBuf = Buffer.alloc(fatCount * S, 0xff);
  fat.forEach((v, i) => fatBuf.writeUInt32LE(v >>> 0, i * 4));
  for (let i = 0; i < fatCount; i++) fatBuf.copy(sectors[fatFirst + i], 0, i * S, (i + 1) * S);
  const head = Buffer.alloc(S);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(head);
  head.writeUInt16LE(0x3e, 0x18);
  head.writeUInt16LE(3, 0x1a);
  head.writeUInt16LE(0xfffe, 0x1c);
  head.writeUInt16LE(9, 0x1e);
  head.writeUInt16LE(6, 0x20);
  head.writeUInt32LE(fatCount, 0x2c);
  head.writeUInt32LE(dirStart, 0x30);
  head.writeUInt32LE(4096, 0x38);
  head.writeUInt32LE(miniFatStart, 0x3c);
  head.writeUInt32LE(miniFat.length ? miniFatBuf.length / S : 0, 0x40);
  head.writeUInt32LE(END, 0x44);
  for (let i = 0; i < 109; i++) head.writeUInt32LE(i < fatCount ? fatFirst + i : NOSTREAM, 0x4c + i * 4);
  return Buffer.concat([head, ...sectors]);
}

/**
 * A Word 97 document's two streams: `word` (the FIB, then the text) and `table` (the attached-template list and the
 * piece table that says where each run of text is). `pieces` splits the text (in reading order); `reversed` stores them
 * in the stream back to front, as an edited document may; `utf16` stores two bytes a letter; `template` is the attached
 * template's path (or `assoc`, the list's 18 strings); `nFib` the version (0xC1 is Word 97 and later, 0x65 Word 6, 0x68
 * Word 95).
 */
export function wordParts(text, { flags = 0, utf16 = false, pad = 4096, pieces = [text], reversed = false, template = '', nFib = 0xc1, assoc: own = null } = {}) {
  const FIB = 0x400;
  const fib = Buffer.alloc(FIB);
  fib.writeUInt16LE(0xa5ec, 0);
  fib.writeUInt16LE(nFib, 2);
  fib.writeUInt16LE(flags | 0x0200, 0x0a); // the table stream is 1Table
  fib.writeUInt16LE(14, 0x20);
  fib.writeUInt16LE(22, 0x3e);
  fib.writeUInt16LE(0x5d, 0x98);
  // the text, piece by piece
  const order = pieces.map((p, i) => i);
  if (reversed) order.reverse();
  const bodies = [];
  const fcs = [];
  let at = FIB;
  for (const i of order) {
    const b = Buffer.from(pieces[i], utf16 ? 'utf16le' : 'latin1');
    fcs[i] = utf16 ? at : ((at * 2) | 0x40000000) >>> 0;
    bodies.push(b);
    at += b.length;
  }
  // the table: the attached-template list (SttbfAssoc), then the Clx (its piece table)
  // (`assoc` gives all 18 strings of the list at once)
  const strings = own ?? Array.from({ length: 18 }, (_, i) => (i === 1 ? template : ''));
  const assoc = Buffer.concat([Buffer.from([0xff, 0xff, 18, 0, 0, 0]), ...strings.map((s) => {
    const h = Buffer.alloc(2);
    h.writeUInt16LE(s.length, 0);
    return Buffer.concat([h, Buffer.from(s, 'utf16le')]);
  })]);
  const n = pieces.length;
  const plc = Buffer.alloc((n + 1) * 4 + n * 8);
  let cp = 0;
  for (let i = 0; i < n; i++) {
    plc.writeUInt32LE(cp, i * 4);
    cp += pieces[i].length;
    plc.writeUInt32LE(fcs[i], (n + 1) * 4 + i * 8 + 2);
  }
  plc.writeUInt32LE(cp, n * 4);
  const head = Buffer.alloc(5);
  head[0] = 2;
  head.writeUInt32LE(plc.length, 1);
  const clx = Buffer.concat([head, plc]);
  const table = Buffer.concat([assoc, clx]);
  fib.writeUInt32LE(0, 0x19a);
  fib.writeUInt32LE(assoc.length, 0x19e);
  fib.writeUInt32LE(assoc.length, 0x1a2);
  fib.writeUInt32LE(clx.length, 0x1a6);
  const word = Buffer.concat([fib, ...bodies]);
  return { word: word.length >= pad ? word : Buffer.concat([word, Buffer.alloc(pad - word.length)]), table };
}
/** A whole .doc: its Word streams and `extra` entries. */
export const makeDoc = (text, opts = {}, extra = []) => {
  const { word, table } = wordParts(text, opts);
  return makeCompound([{ name: 'WordDocument', data: word }, { name: '1Table', data: table }, ...extra]);
};
/** Excel's main stream: BIFF records (type, data). */
export const record = (type, data = Buffer.alloc(0)) => {
  const h = Buffer.alloc(4);
  h.writeUInt16LE(type, 0);
  h.writeUInt16LE(data.length, 2);
  return Buffer.concat([h, data]);
};

const xml = Buffer.from('<?xml version="1.0"?><x/>');
const rels = Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
export const SAMPLES = {
  pdf: () => Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  png: () => makePng(),
  jpg: () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'), Buffer.alloc(40)]),
  gif: () => Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(30)]),
  webp: () => Buffer.concat([Buffer.from('RIFF'), Buffer.from([40, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(40)]),
  docx: () => makeZip({ '[Content_Types].xml': xml, '_rels/.rels': rels, 'word/document.xml': xml }),
  xlsx: () => makeZip({ '[Content_Types].xml': xml, 'xl/workbook.xml': xml }),
  pptx: () => makeZip({ '[Content_Types].xml': xml, 'ppt/presentation.xml': xml }),
  txt: () => Buffer.from('Our brief: move 40 projects.\nThanks, Jane\n', 'utf8'),
  doc: () => makeDoc('Our brief, in plain words.'),
  xls: () => makeCompound([{ name: 'Workbook', data: Buffer.concat([record(0x0809, Buffer.alloc(16)), record(0x000a)]) }]),
  zip: () => makeZip({ 'brief/plan.pdf': Buffer.from('%PDF-1.4\n%%EOF\n'), 'brief/notes.txt': Buffer.from('Notes.\n') }),
};

/**
 * POST multipart/form-data to the site host: `fields` {name: text}, `files` [{field, filename, data, type}]. Returns
 * {status, headers, json, text}. `headers` can add or replace any header (Origin, Content-Type, X-Forwarded-For).
 */
export function siteMultipart(port, p, { fields = {}, files = [], headers = {}, boundary = '----MarkstageTest7MA4YWxk', raw = null } = {}) {
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  for (const f of files) chunks.push(Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${f.filename}"\r\nContent-Type: ${f.type ?? 'application/octet-stream'}\r\n\r\n`, 'utf8'), f.data, Buffer.from('\r\n')]));
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  const payload = raw ?? Buffer.concat(chunks);
  const h = { Host: SITE, Origin: `https://${SITE}`, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': payload.length, Accept: 'application/json', ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: h }, (res) => {
      const out = [];
      res.on('data', (c) => out.push(c));
      res.on('end', () => {
        const text = Buffer.concat(out).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

/**
 * An AppleDouble file as a Mac zip keeps it beside a file (`__MACOSX/._name`): Finder info (type, creator, flags), its
 * extended attributes by name, and a resource fork of `fork` bytes. Laid out as ditto writes it.
 */
export function appleDouble({ type = '\0\0\0\0', creator = '\0\0\0\0', flags = 0, attrs = ['com.apple.provenance'], fork = 0 } = {}) {
  const entries = [];
  let p = 36 + 36;
  for (const name of attrs) {
    const n = Buffer.from(`${name}\0`, 'latin1');
    const e = Buffer.alloc((11 + n.length + 3) & ~3);
    e.writeUInt32BE(0, 0);
    e.writeUInt32BE(1, 4);
    e[10] = n.length;
    n.copy(e, 11);
    entries.push(e);
    p += e.length;
  }
  const attrHead = Buffer.alloc(36);
  attrHead.write('ATTR', 0, 'latin1');
  attrHead.writeUInt16BE(attrs.length, 34);
  const finder = Buffer.alloc(32);
  finder.write(type, 0, 'latin1');
  finder.write(creator, 4, 'latin1');
  finder.writeUInt16BE(flags, 8);
  const info = Buffer.concat([finder, Buffer.alloc(2), attrHead, ...entries, Buffer.from([1])]);
  const head = Buffer.alloc(50);
  Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]).copy(head, 0);
  head.writeUInt16BE(2, 24);
  head.writeUInt32BE(9, 26);
  head.writeUInt32BE(50, 30);
  head.writeUInt32BE(info.length, 34);
  head.writeUInt32BE(2, 38);
  head.writeUInt32BE(50 + info.length, 42);
  head.writeUInt32BE(fork, 46);
  return Buffer.concat([head, info, Buffer.alloc(fork, 0x41)]);
}
