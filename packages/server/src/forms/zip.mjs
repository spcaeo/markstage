// Reached only when a form's file field names `zip` in its accept list (sniffFile opens nothing else with it).
// Is this zip a plain folder of documents? (forms/files.mjs, kind `zip`, docs/API-INBOX.md "File upload")
// A form that takes a zip takes it only when every file in it is a kind that form takes on its own, told from that
// file's own bytes, AND named as that kind: a PDF called something.pdf, an Office document (checked like one sent
// alone: no macros, embedded objects or links out), an old Word or Excel file (forms/ole.mjs), a picture or plain text
// (.txt). The name counts because the person who unpacks the zip opens a file by its name: a "text" file called
// invoice.js runs as a script, a PDF called app.hta as a program. So a zip never carries what the form would refuse sent
// alone: no programs, scripts, pages, shortcuts, macros, links, and no archive inside the archive.
// The zip itself is read like an Office container (forms/office.mjs): every name in its central directory, each entry
// unpacked in memory only to read it, never written out, and only within fixed bounds:
//   - at most 1000 entries, names of at most 255 characters and 32 folders deep, no `..`, no absolute path, no `\`, no
//     control or direction-changing characters, none of the characters Windows refuses (`: * ? " < > |`), no part that
//     ends in a dot or a space, no device name (CON, NUL, COM1…), all of this also in the name's compatibility form (a
//     full-width ＼ or ／ or ＣＯＮ is what an older unzipper writes as \, / or CON), no two entries with one name (case
//     and compatibility forms folded, so ſ and s, ﬁ and fi are one name, as on a Mac or Windows disk), and no file whose name
//     is also used as a folder above another (a local header that names another file than the directory does is refused);
//   - the file laid out plainly, as every unpacker reads it alike: the first entry at the very start, each entry's local
//     header, name, extra fields and data followed at once by the next one, the last by the directory, the directory by
//     its end record, and that record's comment reaching the end of the file. Each local header says what the directory
//     says (flags, method, CRC, sizes, name; a header that leaves its sizes to a data descriptor after the data, as a
//     Mac's Compress does, may say 0, and its descriptor must then say what the directory says), each packed entry's
//     data ends exactly where its size says (a streaming unzipper reads what follows as the next entry), and each
//     unpacked entry matches its CRC. (A Mac unzipper reads the local headers in order, others the directory: a file hidden
//     between them, or inside another entry's data, would be unpacked by one and never checked by the other);
//   - only the extra fields that keep times and owners (0x5455, 0x5855, 0x7875, 0x000a): any other could give the entry another
//     name (0x7075, 0x6375), make it a link (libarchive's 0x6c78, PKWARE's 0x000d) or change its sizes (0x0001);
//   - only plain files and folders: a symbolic link (or any other special file) is refused, whatever it points at;
//   - at most 100 MB unpacked in all, each entry unpacked to no more than the size it declares (a zip bomb stops
//     there), and no entry more than 200 times its packed size;
//   - at most 50 Office files, and one budget of XML read for all of them together (forms/office.mjs officeBudget), so
//     a small zip of many copies of one document costs what one costs;
//   - nothing locked with a password (it could not be checked), only the two plain ways of packing (stored, deflate).
// A Mac's own metadata (`__MACOSX/._name` and `.DS_Store`) is let through only when its bytes are that metadata, and a
// `__MACOSX/<folder>/._<name>` only when `<folder>/<name>` is in the zip too (so it cannot carry a name of its own, such
// as `._run.cmd`). A Mac unzipper puts that metadata back on the file, so it is read whole: only the attributes a
// download or a copy leaves (where it came from, its quarantine, its text encoding, tags) are taken; an "open with"
// (com.apple.LaunchServices.*) or any other attribute, a resource fork with data, or Finder info with a type, a creator
// or flags beyond "seen" and a colour label is refused. A file marked as a program that can run (a Unix run bit) is
// refused too: unpacked, it would keep that mark.
// Not a virus scan: the team still opens attachments as it would any attachment.
import zlib from 'node:zlib';
import { listZip, officeBudget } from './office.mjs';

export const ZIP_LIMITS = Object.freeze({ entries: 1000, nameChars: 255, depth: 32, unpacked: 100 * 1024 * 1024, ratio: 200, office: 50 });
/** The names each kind may have inside a zip (the extension, in any case). Anything else is refused. */
export const ZIP_NAMES = Object.freeze({ pdf: ['pdf'], docx: ['docx'], xlsx: ['xlsx'], pptx: ['pptx'], png: ['png'], jpg: ['jpg', 'jpeg'], webp: ['webp'], gif: ['gif'], txt: ['txt'], doc: ['doc'], xls: ['xls'] });
const LOCAL = 0x04034b50;
const BAD_CHAR = /[\\:*?"<>|\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
// the extra fields a zip may carry: extended times (0x5455), Unix owner (0x7875) and NTFS times (0x000a), all of which
// leave the entry's name, kind and sizes alone
const SAFE_FIELDS = new Set([0x5455, 0x5855, 0x7875, 0x000a]);
const DESCRIPTOR = 0x8;
const DESCRIPTOR_SIG = 0x08074b50;
// the kinds of file a Unix mode can say (S_IFMT): only a plain file and a folder are taken
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
// Windows' "reparse point" attribute: a link or a junction
const REPARSE = 0x400;

/** A name that may be unpacked as it is, on any system, as written and in its compatibility form. */
const safeName = (name) => plainName(name) && plainName(name.normalize('NFKC'));
/** A relative path with plain parts. */
function plainName(name) {
  if (!name || name.length > ZIP_LIMITS.nameChars || BAD_CHAR.test(name) || name.startsWith('/')) return false;
  const parts = name.split('/');
  if (parts.length > ZIP_LIMITS.depth + 1) return false;
  // (a folder's own entry ends with "/": its last part is empty)
  return parts.every((p, i) => {
    if (p === '') return i === parts.length - 1 && i > 0;
    if (p === '.' || p === '..' || p.endsWith('.') || p.endsWith(' ')) return false;
    return !DEVICE.test(p.split('.')[0].trimEnd());
  });
}

/** The ids of the extra fields in buf[at, at+len): [id…], or null when a field runs past the end. */
function extraIds(buf, at, len) {
  const ids = [];
  const end = at + len;
  if (end > buf.length) return null;
  let p = at;
  while (p + 4 <= end) {
    const size = buf.readUInt16LE(p + 2);
    if (p + 4 + size > end) return null;
    ids.push(buf.readUInt16LE(p));
    p += 4 + size;
  }
  return ids;
}

/**
 * The local header for an entry: its own name, extra fields and where its data ends, or null when there is no plain
 * local header there or it says something other than the directory (flags, method, CRC, sizes).
 */
function localHeader(buf, e) {
  if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) return null;
  const len = buf.readUInt16LE(e.local + 26);
  const extraLen = buf.readUInt16LE(e.local + 28);
  const dataEnd = e.local + 30 + len + extraLen + e.csize;
  if (dataEnd > buf.length) return null;
  const later = (e.flags & DESCRIPTOR) !== 0;
  // (with a descriptor, the local header may leave a value at 0; otherwise it must say what the directory says)
  const agrees = (at, value) => buf.readUInt32LE(at) === value || (later && buf.readUInt32LE(at) === 0);
  const same = buf.readUInt16LE(e.local + 6) === e.flags && buf.readUInt16LE(e.local + 8) === e.method && agrees(e.local + 14, e.crc) && agrees(e.local + 18, e.csize) && agrees(e.local + 22, e.usize);
  if (!same) return null;
  let end = dataEnd;
  if (later) {
    const says = (at) => at + 12 <= buf.length && buf.readUInt32LE(at) === e.crc && buf.readUInt32LE(at + 4) === e.csize && buf.readUInt32LE(at + 8) === e.usize;
    if (dataEnd + 16 <= buf.length && buf.readUInt32LE(dataEnd) === DESCRIPTOR_SIG && says(dataEnd + 4)) end = dataEnd + 16;
    else if (says(dataEnd)) end = dataEnd + 12;
    else return null;
  }
  return { name: buf.subarray(e.local + 30, e.local + 30 + len).toString(e.flags & 0x800 ? 'utf8' : 'latin1'), extra: extraIds(buf, e.local + 30 + len, extraLen), end };
}

/** Is the zip laid out plainly: entries back to back from the start, then the directory, then its end record, to the end? */
function plainLayout(buf, entries, ends) {
  const L = entries.layout;
  if (!L || L.disk !== 0 || L.cdDisk !== 0 || L.onDisk !== L.count || L.count !== entries.length) return false;
  if (L.cdEnd !== L.cdAt + L.cdSize || L.cdEnd !== L.eocdAt || L.eocdAt + 22 + L.commentLen !== buf.length) return false;
  const order = entries.map((e, i) => [e.local, ends[i]]).sort((a, b) => a[0] - b[0]);
  let at = 0;
  for (const [start, end] of order) {
    if (start !== at) return false;
    at = end;
  }
  return at === L.cdAt;
}

/** What the entry is on the system that made it: 'file', 'folder', or null (a link or another special file). */
function entryKind(e) {
  const isFolder = e.name.endsWith('/');
  if (e.attrs & REPARSE) return null;
  const type = (e.attrs >>> 16) & S_IFMT;
  if (type === 0) return isFolder ? 'folder' : 'file';
  if (type === S_IFDIR) return isFolder ? 'folder' : null;
  if (type === S_IFREG) return isFolder ? null : 'file';
  return null;
}

/** One entry's bytes, unpacked to exactly the size the directory declares and matching its CRC, or null. */
function entryBytes(buf, e) {
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const data = buf.subarray(start, start + e.csize);
  if (data.length !== e.csize) return null;
  let out;
  if (e.method === 0) out = e.csize === e.usize ? data : null;
  else if (e.usize === 0) out = e.csize <= 2 ? Buffer.alloc(0) : null;
  else {
    try {
      // (the packed data must end exactly at its size: a deflate stream that ends early leaves bytes a streaming
      // unzipper reads as the next entry)
      const r = zlib.inflateRawSync(data, { maxOutputLength: e.usize, info: true });
      if (r.engine.bytesWritten !== data.length) return null;
      out = r.buffer;
    } catch {
      // more than it declared (a bomb), cut short, or not deflate at all
      return null;
    }
  }
  return out && out.length === e.usize && zlib.crc32(out) >>> 0 === e.crc ? out : null;
}

const APPLE_DOUBLE = [0x00, 0x05, 0x16, 0x07];
// the extended attributes a Mac zip of a downloaded or copied file carries, none of which says how the file opens
const SAFE_ATTRS = new Set(['com.apple.quarantine', 'com.apple.provenance', 'com.apple.TextEncoding', 'com.apple.lastuseddate#PS', 'com.apple.metadata:kMDItemWhereFroms', 'com.apple.metadata:kMDItemDownloadedDate', 'com.apple.metadata:_kMDItemUserTags']);
// Finder flags that are only how a file looks (a colour label, "has been seen", invisible)
const SAFE_FINDER_FLAGS = 0x000e | 0x0100 | 0x4000;
/**
 * Is this AppleDouble file (the metadata a Mac zip keeps beside a file) only harmless metadata? Every entry is read
 * with bounds: Finder info with no type, creator or behaviour flags, an empty resource fork, and extended attributes
 * from SAFE_ATTRS only. Anything it cannot read whole is refused.
 */
function plainAppleDouble(b) {
  if (b.length < 26 || !startsWith(b, APPLE_DOUBLE) || b.readUInt32BE(4) !== 0x00020000) return false;
  const count = b.readUInt16BE(24);
  if (count > 4 || 26 + count * 12 > b.length) return false;
  for (let i = 0; i < count; i++) {
    const id = b.readUInt32BE(26 + i * 12);
    const off = b.readUInt32BE(30 + i * 12);
    const len = b.readUInt32BE(34 + i * 12);
    if (off + len > b.length) return false;
    if (id === 2) {
      if (len !== 0) return false;
    } else if (id === 9) {
      if (len < 32 || b.readUInt32BE(off) !== 0 || b.readUInt32BE(off + 4) !== 0 || b.readUInt16BE(off + 8) & ~SAFE_FINDER_FLAGS) return false;
      if (len > 32 && !plainAttrs(b, off + 34, off + len)) return false;
    } else return false;
  }
  return true;
}
/** The extended attributes after Finder info ("ATTR" header at `at`, up to `end`): every name in SAFE_ATTRS. */
function plainAttrs(b, at, end) {
  if (at + 36 > end || b.toString('latin1', at, at + 4) !== 'ATTR') return false;
  const n = b.readUInt16BE(at + 34);
  if (n > 64) return false;
  let p = at + 36;
  for (let k = 0; k < n; k++) {
    if (p + 11 > end) return false;
    const voff = b.readUInt32BE(p);
    const vlen = b.readUInt32BE(p + 4);
    const nameLen = b[p + 10];
    if (nameLen < 2 || p + 11 + nameLen > end || voff + vlen > b.length || b[p + 11 + nameLen - 1] !== 0) return false;
    if (!SAFE_ATTRS.has(b.toString('latin1', p + 11, p + 11 + nameLen - 1))) return false;
    // (entries are aligned to four bytes)
    p = (p + 11 + nameLen + 3) & ~3;
  }
  return true;
}
const DS_STORE = [0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31];
const startsWith = (b, bytes) => b.length >= bytes.length && bytes.every((x, i) => b[i] === x);
/**
 * A Mac's own metadata, by its name and its bytes: true, false (not that name), or null (that name, other bytes, or the
 * metadata of an entry the zip does not hold). `seen` is the zip's entry keys.
 */
function macMeta(name, bytes, seen) {
  const base = name.slice(name.lastIndexOf('/') + 1);
  if (name.startsWith('__MACOSX/')) {
    if (base === '') return true;
    if (!base.startsWith('._') || !plainAppleDouble(bytes)) return null;
    const folder = name.slice('__MACOSX/'.length, name.length - base.length);
    return seen.has(keyOf(folder + base.slice(2))) ? true : null;
  }
  if (base === '.DS_Store') return startsWith(bytes, DS_STORE) ? true : null;
  return false;
}

const extOf = (name) => {
  const base = name.slice(name.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
};
// (case and compatibility forms folded, as a Mac or Windows disk folds them: ſ is s, ﬁ is fi, Ａ is a)
const keyOf = (name) => name.replace(/\/$/, '').normalize('NFKC').toUpperCase().toLowerCase();

/**
 * {type: 'zip'} for a zip whose every file is a kind `sniff(bytes, budget)` (forms/files.mjs sniffFile, which refuses an
 * archive inside) says is one of `accept` (by default every kind in ZIP_NAMES) and is named as that kind, or
 * {type: null, why} in words.
 */
export function zipOf(buf, sniff, { accept = Object.keys(ZIP_NAMES) } = {}) {
  const kinds = accept.filter((k) => ZIP_NAMES[k]);
  const entries = listZip(buf);
  if (!entries) return { type: null, why: 'it is a damaged zip file' };
  if (entries.length > ZIP_LIMITS.entries) return { type: null, why: `it holds more than ${ZIP_LIMITS.entries} files` };
  const seen = new Set();
  const files = new Set();
  const ends = [];
  let total = 0;
  for (const e of entries) {
    if (!safeName(e.name)) return { type: null, why: 'a file in it has a name that is not safe to unpack' };
    const key = keyOf(e.name);
    if (seen.has(key)) return { type: null, why: 'two files in it have the same name' };
    seen.add(key);
    if (e.flags & 1) return { type: null, why: 'it is locked with a password, so it cannot be checked' };
    // (sizes after the data only for packed entries, whose data ends by itself: a stored one has no end to find)
    if (e.flags & DESCRIPTOR && e.method !== 8) return { type: null, why: 'it is written in a way Markstage does not read (sizes after stored data)' };
    if (e.method !== 0 && e.method !== 8) return { type: null, why: 'it is packed in a way Markstage does not read' };
    const kind = entryKind(e);
    if (!kind) return { type: null, why: `${e.name} in it is a link or a special file, not a plain file or folder` };
    if (kind === 'file') files.add(key);
    // (a Unix run bit on a file: unpacked, it stays a program that can run)
    if (kind === 'file' && (e.attrs >>> 16) & 0o111) return { type: null, why: `${e.name} in it is marked as a program that can run` };
    const local = localHeader(buf, e);
    if (!local || local.name !== e.name) return { type: null, why: 'it is a damaged zip file' };
    ends.push(local.end);
    const central = extraIds(buf, e.extraAt, e.extraLen);
    if (!central || !local.extra) return { type: null, why: 'it is a damaged zip file' };
    if ([...central, ...local.extra].some((id) => !SAFE_FIELDS.has(id))) return { type: null, why: `${e.name} in it carries extra fields Markstage does not read (a second name, a link or other sizes)` };
    total += e.usize;
    if (total > ZIP_LIMITS.unpacked) return { type: null, why: 'it unpacks to more than 100 MB' };
    if (e.usize > Math.max(e.csize, 1) * ZIP_LIMITS.ratio && e.usize > 1024 * 1024) return { type: null, why: 'a file in it is packed too tightly to be a document (a zip bomb)' };
  }
  if (!plainLayout(buf, entries, ends)) return { type: null, why: 'it is not laid out as a plain zip file (something is hidden between or inside its entries)' };
  // a file's name used as a folder above another entry (a link "docs" and "docs/notes.txt", or a file and a folder)
  for (const key of seen) {
    for (let i = key.indexOf('/'); i !== -1; i = key.indexOf('/', i + 1)) {
      if (files.has(key.slice(0, i))) return { type: null, why: 'a file in it has the name of a folder in it' };
    }
  }
  const budget = officeBudget();
  let office = 0;
  for (const e of entries) {
    if (e.name.endsWith('/')) {
      if (e.usize !== 0) return { type: null, why: 'it is a damaged zip file' };
      continue;
    }
    const bytes = entryBytes(buf, e);
    if (!bytes) return { type: null, why: 'a file in it cannot be unpacked plainly' };
    const meta = macMeta(e.name, bytes, seen);
    if (meta === true) continue;
    if (meta === null) return { type: null, why: `${e.name} is not what its name says` };
    const ext = extOf(e.name);
    if (!bytes.length) {
      if (!kinds.some((k) => ZIP_NAMES[k].includes(ext))) return { type: null, why: `${e.name} in it is refused: its name is not one of a kind this form takes` };
      continue;
    }
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && ++office > ZIP_LIMITS.office) return { type: null, why: `it holds more than ${ZIP_LIMITS.office} Office files` };
    const found = sniff(bytes, budget);
    if (!found.type) return { type: null, why: `${e.name} in it is refused: ${found.why}` };
    if (!kinds.includes(found.type)) return { type: null, why: `${e.name} in it is refused: its kind is not one this form takes` };
    if (!ZIP_NAMES[found.type].includes(ext)) return { type: null, why: `${e.name} in it is refused: its name does not say what it is (a ${ZIP_NAMES[found.type][0].toUpperCase()} file must end in .${ZIP_NAMES[found.type].join(' or .')})` };
  }
  return { type: 'zip' };
}
