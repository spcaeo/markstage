// NOT REACHABLE FROM A FORM until the archive review is done: a form's config refuses the kinds `zip`, `doc`, `xls` and
// `ppt` (forms/files.mjs PLANNED_KINDS), and sniffFile opens a file with this reader only when the field's list names
// one of them. Kept, with its unit tests, for the release that switches it on after its own security review.
// Is this old binary Office file (a Word .doc or an Excel .xls, Microsoft's "compound file") a plain document? (forms/files.mjs,
// kinds `doc` and `xls`, docs/API-INBOX.md "File upload")
// A compound file is a small file system of its own: storages (folders) and streams (files), found through sector
// chains. It is read with bounds on everything (the sector chains are followed at most once per sector, so a loop
// stops; at most 10,000 directory entries), and refused when Markstage cannot tell what it holds. Refused:
//   - macros: a VBA storage or stream (`Macros`, `VBA`, `_VBA_PROJECT_CUR`, `_VBA_PROJECT`, `PROJECT`, `dir`), and in
//     Excel a macro sheet or a VBA module sheet (Excel 4 macros live in the workbook itself, not in a storage);
//   - embedded or linked objects: Word's `ObjectPool`, Excel's `MBD…` storages, an `Ole10Native` package, an OLE link
//     (`\x01Ole`, `ObjInfo`), or any other storage than the ones a plain document has;
//   - in Excel, a link to another workbook or a DDE link (a SUPBOOK record that is not the workbook's own);
//   - in Word, a "fast-saved" file, a password-locked one, and a Word 6 or 95 file (an older layout Markstage does not
//     read). The text is read in its reading order through the piece table (the list of where each run of text sits in
//     the stream, which need not be in order), and its fields (between the marks 0x13, 0x14 and 0x15) are read as Word
//     reads them: a DDE or DDEAUTO field (a command run when the document is opened), a field that fetches something
//     from another address when the document is opened (INCLUDEPICTURE, INCLUDETEXT, LINK, IMPORT), and a field inside
//     another field's instruction (whose result would become part of the instruction, "DD" + "EAUTO") are refused. The
//     letters DDE as a word anywhere in the stream are refused too, as before. An attached template from another
//     address (a web address or a \\server share) is refused, as in .docx;
//   - in Excel, an Excel 5 or 95 workbook (a `Book` stream: its links are written another way);
//   - two streams of one name (in any case: which one Word or Excel opens is not certain);
//   - anything that is not a Word document or an Excel workbook (an old PowerPoint file is refused too: its macros sit
//     inside its main stream, which Markstage does not read), and anything damaged.
// Not a virus scan: the team still opens attachments as it would any attachment.

import { BAD_FIELDS, fieldName } from './office.mjs';

// (BAD_FIELDS and fieldName: the same list and the same reading of a field's name as a .docx)
const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const MAX_ENTRIES = 10_000;
const FREE = 0xffffffff;
const END = 0xfffffffe;
// names of streams and storages that carry macros or objects (compared in lower case)
const BAD = new Set(['macros', 'vba', '_vba_project_cur', '_vba_project', 'project', 'projectwm', 'dir', 'objectpool', 'ole10native', '\u0001ole10native', '\u0001ole', 'objinfo', '\u0003objinfo', 'package', '\u0001ole10itemname', 'linkinfo']);
// the storages a plain document may have (anything else is refused: Markstage cannot tell what it is)
const STORAGES = new Set(['msodatastore', '_xmlsignatures', '_signatures']);
const DDE = /(^|[^A-Za-z])DDE(AUTO)?([^A-Za-z]|$)/i;
// an address somewhere else: a Windows share (\\server or //server), or a scheme ("http:", "file:") that starts a word:
// the scheme is matched only where a word starts, so a long run of letters is not tried from each of its letters
// (the pattern that did took 14.5 s on 160,000 letters)
const REMOTE = /\\\\|\/\/|(?:^|[^A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]+:/;
const MAX_PIECES = 100_000;

class Bad extends Error {}
const fail = (why) => {
  throw new Bad(why);
};

/** The compound file's streams by name: {entries: [{name, type, start, size}], read(entry)}, or throws Bad. */
function openCompound(buf) {
  if (buf.length < 512 || !buf.subarray(0, 8).equals(SIGNATURE)) fail('it is not a document');
  const shift = buf.readUInt16LE(0x1e);
  if (shift !== 9 && shift !== 12) fail('it is a damaged document');
  const size = 1 << shift;
  const miniShift = buf.readUInt16LE(0x20);
  if (miniShift !== 6) fail('it is a damaged document');
  const sectors = Math.floor((buf.length - size) / size) + (buf.length % size ? 1 : 0);
  const at = (s) => size + s * size;
  const sector = (s) => {
    if (s >= sectors) fail('it is a damaged document');
    return buf.subarray(at(s), Math.min(at(s) + size, buf.length));
  };
  // the FAT: its sectors from the header's list and the DIFAT chain, each sector visited once
  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const s = buf.readUInt32LE(0x4c + i * 4);
    if (s !== FREE) fatSectors.push(s);
  }
  let difat = buf.readUInt32LE(0x44);
  const visited = new Set();
  while (difat !== END && difat !== FREE) {
    if (visited.has(difat) || visited.size > sectors) fail('it is a damaged document');
    visited.add(difat);
    const d = sector(difat);
    for (let i = 0; i < size / 4 - 1; i++) {
      const s = d.readUInt32LE(i * 4);
      if (s !== FREE) fatSectors.push(s);
    }
    difat = d.readUInt32LE(size - 4);
  }
  if (fatSectors.length > sectors) fail('it is a damaged document');
  const fat = new Uint32Array(fatSectors.length * (size / 4));
  fatSectors.forEach((s, i) => {
    const d = sector(s);
    for (let j = 0; j < size / 4 && j * 4 + 4 <= d.length; j++) fat[i * (size / 4) + j] = d.readUInt32LE(j * 4);
  });
  /** The sectors of a chain, each at most once (a loop or a chain past the end is a damaged file). */
  const chain = (start, table, count) => {
    const out = [];
    const seen = new Set();
    for (let s = start; s !== END; s = table[s]) {
      if (s === FREE || s >= count || seen.has(s)) fail('it is a damaged document');
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const readChain = (start, len) => {
    const parts = chain(start, fat, Math.min(sectors, fat.length)).map(sector);
    const all = Buffer.concat(parts);
    if (all.length < len) fail('it is a damaged document');
    return all.subarray(0, len);
  };
  // the directory
  const dirBytes = Buffer.concat(chain(buf.readUInt32LE(0x30), fat, Math.min(sectors, fat.length)).map(sector));
  const count = Math.floor(dirBytes.length / 128);
  if (count > MAX_ENTRIES) fail('it has too many parts');
  const entries = [];
  for (let i = 0; i < count; i++) {
    const e = dirBytes.subarray(i * 128, i * 128 + 128);
    const type = e[0x42];
    if (type === 0) continue;
    if (type !== 1 && type !== 2 && type !== 5) fail('it is a damaged document');
    const nameLen = e.readUInt16LE(0x40);
    if (nameLen < 2 || nameLen > 64 || nameLen % 2) fail('it is a damaged document');
    const name = e.subarray(0, nameLen - 2).toString('utf16le');
    const sizeLow = e.readUInt32LE(0x78);
    const sizeHigh = shift === 9 ? 0 : e.readUInt32LE(0x7c);
    if (sizeHigh) fail('it is a damaged document');
    entries.push({ name, type, start: e.readUInt32LE(0x74), size: sizeLow });
  }
  const root = entries.find((e) => e.type === 5);
  if (!root) fail('it is a damaged document');
  const cutoff = buf.readUInt32LE(0x38);
  let mini = null;
  const read = (e) => {
    if (e.size > buf.length) fail('it is a damaged document');
    if (e.size >= cutoff) return readChain(e.start, e.size);
    if (!mini) {
      const stream = readChain(root.start, root.size);
      const miniFatLen = buf.readUInt32LE(0x40);
      const miniFatBytes = miniFatLen ? readChain(buf.readUInt32LE(0x3c), Math.min(miniFatLen * size, buf.length)) : Buffer.alloc(0);
      const table = new Uint32Array(miniFatBytes.length / 4);
      for (let i = 0; i < table.length; i++) table[i] = miniFatBytes.readUInt32LE(i * 4);
      mini = { stream, table };
    }
    const parts = chain(e.start, mini.table, Math.min(mini.table.length, Math.ceil(mini.stream.length / 64))).map((s) => mini.stream.subarray(s * 64, s * 64 + 64));
    const all = Buffer.concat(parts);
    if (all.length < e.size) fail('it is a damaged document');
    return all.subarray(0, e.size);
  };
  return { entries, read };
}

/** Where an FC/LCB pair of the FIB points: [fc, lcb] for pair `index`, or [0, 0] when the FIB is too short to have it. */
function fibPair(stream, index) {
  const csw = stream.readUInt16LE(0x20);
  const cslwAt = 0x22 + csw * 2;
  if (cslwAt + 2 > stream.length) fail('it is a damaged document');
  const cbAt = cslwAt + 2 + stream.readUInt16LE(cslwAt) * 4;
  if (cbAt + 2 > stream.length) fail('it is a damaged document');
  if (stream.readUInt16LE(cbAt) <= index) return [0, 0];
  const at = cbAt + 2 + index * 8;
  if (at + 8 > stream.length) fail('it is a damaged document');
  return [stream.readUInt32LE(at), stream.readUInt32LE(at + 4)];
}

/** The document's text in reading order, through the piece table (the Clx in the table stream). */
function wordText(stream, table) {
  const [fcClx, lcbClx] = fibPair(stream, 33);
  if (!lcbClx || fcClx + lcbClx > table.length) fail('it is a damaged document');
  const clx = table.subarray(fcClx, fcClx + lcbClx);
  let p = 0;
  // formatting runs (Prc) come first: skipped
  while (p < clx.length && clx[p] === 1) {
    if (p + 3 > clx.length) fail('it is a damaged document');
    const cb = clx.readInt16LE(p + 1);
    if (cb < 0) fail('it is a damaged document');
    p += 3 + cb;
  }
  if (p + 5 > clx.length || clx[p] !== 2) fail('it is a damaged document');
  const lcb = clx.readUInt32LE(p + 1);
  const plc = clx.subarray(p + 5, p + 5 + lcb);
  if (plc.length !== lcb || lcb < 16 || (lcb - 4) % 12) fail('it is a damaged document');
  const n = (lcb - 4) / 12;
  if (n > MAX_PIECES) fail('it is a damaged document');
  const parts = [];
  let chars = 0;
  for (let i = 0; i < n; i++) {
    const from = plc.readUInt32LE(i * 4);
    const to = plc.readUInt32LE(i * 4 + 4);
    if (to < from) fail('it is a damaged document');
    const len = to - from;
    chars += len;
    // every letter takes at least one byte of the stream: more letters than bytes is a damaged (or looping) table
    if (chars > stream.length) fail('it is a damaged document');
    const fc = plc.readUInt32LE((n + 1) * 4 + i * 8 + 2);
    const compressed = (fc & 0x40000000) !== 0;
    const at = compressed ? (fc & 0x3fffffff) / 2 : fc;
    const size = compressed ? len : len * 2;
    if (!Number.isInteger(at) || at + size > stream.length) fail('it is a damaged document');
    parts.push(stream.subarray(at, at + size).toString(compressed ? 'latin1' : 'utf16le'));
  }
  return parts.join('');
}

/** Each field's instruction, as Word reads it: the text between 0x13 and 0x14 (or 0x15), its nested fields left out. */
function checkFields(text) {
  const open = []; // [{instr: [letters], inInstr, nested}]
  const judge = (f) => {
    if (f.nested) fail('it has a field inside another field’s instruction, which Markstage cannot read whole');
    const instr = f.instr.join('');
    const word = fieldName(instr);
    if (BAD_FIELDS.has(word) || DDE.test(instr)) {
      fail(word.startsWith('DDE') || DDE.test(instr) ? 'it holds a DDE field (a command that runs when the document is opened)' : `it holds an ${word} field (it fetches from another address when the document is opened)`);
    }
  };
  let from = -1; // where the current run of instruction letters started
  const flush = (i) => {
    if (from >= 0) open[open.length - 1].instr.push(text.slice(from, i));
    from = -1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x13 || c === 0x14 || c === 0x15) flush(i);
    if (c === 0x13) {
      const parent = open[open.length - 1];
      if (parent?.inInstr) parent.nested = true;
      open.push({ instr: [], inInstr: true, nested: false });
    } else if (c === 0x14) {
      if (open.length) open[open.length - 1].inInstr = false;
    } else if (c === 0x15) {
      if (open.length) judge(open.pop());
    } else if (from < 0 && open.length && open[open.length - 1].inInstr) {
      from = i;
    }
  }
  flush(text.length);
  // fields that never end
  for (const f of open) judge(f);
}

/** A Word document's streams: refused when locked, fast-saved, old, holding a DDE or fetching field, or a template from outside. */
function checkWord(stream, readTable) {
  if (stream.length < 0x22 || stream.readUInt16LE(0) !== 0xa5ec) fail('it is a damaged document');
  if (stream.readUInt16LE(2) < 0xc1) fail('it is a Word 6 or 95 file, which Markstage does not check: save it again as .doc or .docx and send it');
  const flags = stream.readUInt16LE(0x0a);
  if (flags & 0x0100) fail('it is locked with a password, so it cannot be checked');
  if (flags & 0x0004) fail('it was "fast saved", so its fields cannot be read whole: save it again and send it');
  // the letters DDE as a word anywhere, in one-byte or UTF-16 text (a pattern with no repeats: linear)
  if (DDE.test(stream.toString('latin1')) || DDE.test(stream.subarray(0, stream.length - (stream.length % 2)).toString('utf16le')) || DDE.test(stream.subarray(1, stream.length - ((stream.length - 1) % 2)).toString('utf16le'))) {
    fail('it holds a DDE field (a command that runs when the document is opened)');
  }
  const table = readTable(flags & 0x0200 ? '1Table' : '0Table');
  checkFields(wordText(stream, table));
  // the attached template (SttbfAssoc), and every other path in that list: none may be somewhere else
  const [fcAssoc, lcbAssoc] = fibPair(stream, 32);
  if (lcbAssoc) {
    if (fcAssoc + lcbAssoc > table.length) fail('it is a damaged document');
    const assoc = table.subarray(fcAssoc, fcAssoc + lcbAssoc);
    const even = assoc.subarray(0, assoc.length - (assoc.length % 2)).toString('utf16le');
    if (REMOTE.test(even) || REMOTE.test(assoc.toString('latin1'))) fail('it uses a template from another address');
  }
}

/** An Excel workbook's main stream, record by record (type, length, data): macro sheets, VBA modules, links out. */
function checkWorkbook(stream) {
  let at = 0;
  while (at + 4 <= stream.length) {
    const type = stream.readUInt16LE(at);
    const len = stream.readUInt16LE(at + 2);
    const data = stream.subarray(at + 4, at + 4 + len);
    if (data.length !== len) fail('it is a damaged document');
    // FILEPASS: locked with a password
    if (type === 0x002f) fail('it is locked with a password, so it cannot be checked');
    // BOUNDSHEET: the kind of sheet is the high byte of its options (1 an Excel 4 macro sheet, 6 a VBA module)
    if (type === 0x0085) {
      if (len < 6) fail('it is a damaged document');
      const kind = data[5];
      if (kind === 1 || kind === 6) fail('it holds macros');
    }
    // SUPBOOK: the workbook's own (4 bytes, 0x0401) or add-in functions (0x3A01); anything else names another file
    if (type === 0x01ae) {
      const own = len === 4 && (data.readUInt16LE(2) === 0x0401 || data.readUInt16LE(2) === 0x3a01);
      if (!own) fail('it links to another file');
    }
    at += 4 + len;
  }
}

/** {type: 'doc' | 'xls'} for a plain old Word or Excel file, or {type: null, why} in words. */
export function oleOf(buf) {
  try {
    const { entries, read } = openCompound(buf);
    for (const e of entries) {
      const n = e.name.toLowerCase();
      if (BAD.has(n) || (e.type === 1 && n.startsWith('mbd'))) return { type: null, why: 'it holds macros or embedded objects' };
      if (e.type === 1 && !STORAGES.has(n)) return { type: null, why: 'it holds a part Markstage cannot check' };
    }
    // two entries of one name, in any case: which one Word or Excel opens is not certain
    const names = new Set();
    for (const e of entries) {
      if (e.type === 5) continue;
      const n = e.name.toLowerCase();
      if (names.has(n)) return { type: null, why: 'it has two parts of one name' };
      names.add(n);
    }
    const stream = (name) => entries.find((e) => e.type === 2 && e.name.toLowerCase() === name.toLowerCase());
    if (stream('Book')) return { type: null, why: 'it is an Excel 5 or 95 workbook, which Markstage does not check: save it again as .xls or .xlsx and send it' };
    const word = stream('WordDocument');
    const book = stream('Workbook');
    if (word && !book) {
      checkWord(read(word), (name) => {
        const t = stream(name);
        if (!t) fail('it is a damaged document');
        return read(t);
      });
      return { type: 'doc' };
    }
    if (book && !word) {
      checkWorkbook(read(book));
      return { type: 'xls' };
    }
    return { type: null, why: 'it is an old Office file of a kind this form does not take' };
  } catch (e) {
    if (e instanceof Bad) return { type: null, why: e.message };
    return { type: null, why: 'it is a damaged document' };
  }
}
