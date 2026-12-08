// NOT REACHABLE FROM A FORM until the archive review is done: a form's config refuses the kinds `zip`, `doc`, `xls` and
// `ppt` (forms/files.mjs PLANNED_KINDS), and sniffFile opens a file with this reader only when the field's list names
// one of them. Kept, with its unit tests, for the release that switches it on after its own security review.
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
//     ends in a dot or a space, no device name (CON, NUL, COM1…), no two entries with one name, and no file whose name
//     is also used as a folder above another (a local header that names another file than the directory does is refused);
//   - no extra field that gives the entry another name (the Unicode path and comment fields 0x7075 and 0x6375: an
//     unpacker would write the name they hold, not the one checked);
//   - only plain files and folders: a symbolic link (or any other special file) is refused, whatever it points at;
//   - at most 100 MB unpacked in all, each entry unpacked to no more than the size it declares (a zip bomb stops
//     there), and no entry more than 200 times its packed size;
//   - at most 50 Office files, and one budget of XML read for all of them together (forms/office.mjs officeBudget), so
//     a small zip of many copies of one document costs what one costs;
//   - nothing locked with a password (it could not be checked), only the two plain ways of packing (stored, deflate).
// A Mac's own metadata (`__MACOSX/._name` and `.DS_Store`) is let through only when its bytes are that metadata.
// Not a virus scan: the team still opens attachments as it would any attachment.
import zlib from 'node:zlib';
import { listZip, officeBudget } from './office.mjs';

export const ZIP_LIMITS = Object.freeze({ entries: 1000, nameChars: 255, depth: 32, unpacked: 100 * 1024 * 1024, ratio: 200, office: 50 });
/** The names each kind may have inside a zip (the extension, in any case). Anything else is refused. */
export const ZIP_NAMES = Object.freeze({ pdf: ['pdf'], docx: ['docx'], xlsx: ['xlsx'], pptx: ['pptx'], png: ['png'], jpg: ['jpg', 'jpeg'], webp: ['webp'], gif: ['gif'], txt: ['txt'], doc: ['doc'], xls: ['xls'] });
const LOCAL = 0x04034b50;
const BAD_CHAR = /[\\:*?"<>|\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
// the extra fields that carry another name for the entry (Info-ZIP Unicode path, Unicode comment)
const NAME_FIELDS = new Set([0x7075, 0x6375]);
// the kinds of file a Unix mode can say (S_IFMT): only a plain file and a folder are taken
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
// Windows' "reparse point" attribute: a link or a junction
const REPARSE = 0x400;

/** A name that may be unpacked as it is, on any system: a relative path with plain parts. */
function safeName(name) {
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

/** The local header's own name and extra fields for an entry, or null when there is no plain local header there. */
function localHeader(buf, e) {
  if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) return null;
  const len = buf.readUInt16LE(e.local + 26);
  const extraLen = buf.readUInt16LE(e.local + 28);
  if (e.local + 30 + len + extraLen > buf.length) return null;
  return { name: buf.subarray(e.local + 30, e.local + 30 + len).toString(e.flags & 0x800 ? 'utf8' : 'latin1'), extra: extraIds(buf, e.local + 30 + len, extraLen) };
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

/** One entry's bytes, unpacked to exactly the size the directory declares, or null. */
function entryBytes(buf, e) {
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const data = buf.subarray(start, start + e.csize);
  if (data.length !== e.csize) return null;
  if (e.method === 0) return e.csize === e.usize ? data : null;
  if (e.usize === 0) return e.csize <= 2 ? Buffer.alloc(0) : null;
  try {
    const out = zlib.inflateRawSync(data, { maxOutputLength: e.usize });
    return out.length === e.usize ? out : null;
  } catch {
    // more than it declared (a bomb), or not deflate at all
    return null;
  }
}

const APPLE_DOUBLE = [0x00, 0x05, 0x16, 0x07];
const DS_STORE = [0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31];
const startsWith = (b, bytes) => b.length >= bytes.length && bytes.every((x, i) => b[i] === x);
/** A Mac's own metadata, by its name and its bytes: true, false (not that name), or null (that name, other bytes). */
function macMeta(name, bytes) {
  const base = name.slice(name.lastIndexOf('/') + 1);
  if (name.startsWith('__MACOSX/')) return base === '' ? true : base.startsWith('._') && startsWith(bytes, APPLE_DOUBLE) ? true : null;
  if (base === '.DS_Store') return startsWith(bytes, DS_STORE) ? true : null;
  return false;
}

const extOf = (name) => {
  const base = name.slice(name.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
};
const keyOf = (name) => name.replace(/\/$/, '').normalize('NFC').toLowerCase();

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
  let total = 0;
  for (const e of entries) {
    if (!safeName(e.name)) return { type: null, why: 'a file in it has a name that is not safe to unpack' };
    const key = keyOf(e.name);
    if (seen.has(key)) return { type: null, why: 'two files in it have the same name' };
    seen.add(key);
    if (e.flags & 1) return { type: null, why: 'it is locked with a password, so it cannot be checked' };
    if (e.method !== 0 && e.method !== 8) return { type: null, why: 'it is packed in a way Markstage does not read' };
    const kind = entryKind(e);
    if (!kind) return { type: null, why: `${e.name} in it is a link or a special file, not a plain file or folder` };
    if (kind === 'file') files.add(key);
    const local = localHeader(buf, e);
    if (!local || local.name !== e.name) return { type: null, why: 'it is a damaged zip file' };
    const central = extraIds(buf, e.extraAt, e.extraLen);
    if (!central || !local.extra) return { type: null, why: 'it is a damaged zip file' };
    if ([...central, ...local.extra].some((id) => NAME_FIELDS.has(id))) return { type: null, why: `${e.name} in it carries a second name for itself` };
    total += e.usize;
    if (total > ZIP_LIMITS.unpacked) return { type: null, why: 'it unpacks to more than 100 MB' };
    if (e.usize > Math.max(e.csize, 1) * ZIP_LIMITS.ratio && e.usize > 1024 * 1024) return { type: null, why: 'a file in it is packed too tightly to be a document (a zip bomb)' };
  }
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
    const meta = macMeta(e.name, bytes);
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
