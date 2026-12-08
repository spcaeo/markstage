// Files a visitor attaches to a form (docs/API-INBOX.md "File upload"): what may be attached, how a file is told from
// its bytes, and where it is kept.
//   The kind of a file is read from its bytes, never from its name or the Content-Type the visitor's browser sent.
//   Only the kinds named here can be accepted (a form's `accept` picks from them): documents, pictures and plain text.
//   Never SVG, HTML, scripts, programs or macro-enabled Office files. Zips and old .doc and .xls files are PLANNED, not
//   available: a form's config refuses them (forms/config.mjs), and sniffFile refuses a kind outside the field's list
//   before any parsing, so a public form never reaches the zip reader (forms/zip.mjs) or the old Office reader
//   (forms/ole.mjs). Those stay, with their unit tests, until their own security review is done.
//   A file is kept in <dataDir>/form-files/<id>: the id is random, the visitor's file name is never part of a path. It
//   is outside the site and the web root, mode 0600, and only leaves through the Inbox, as a download.
//   Files are kept only for real messages (spam keeps none), and go with their message (a person deleting it, a form's
//   keepDays) at once or at the next sweep.
// A file is not scanned for viruses: the Inbox says so, and the team opens attachments as it would any attachment.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { netOf, newId } from '../util.mjs';
import { officeOf } from './office.mjs';
import { oleOf } from './ole.mjs';
import { zipOf } from './zip.mjs';

const MB = 1024 * 1024;
export const DEFAULT_FILE_BYTES = 5 * MB;
export const MAX_FILE_BYTES = 25 * MB;
export const DEFAULT_DAY_MB = 200;
// how long a file is kept (its message stays); a form's fileKeepDays says otherwise
export const DEFAULT_KEEP_DAYS = 90;

export const FILE_TYPES = {
  pdf: { mime: 'application/pdf', label: 'PDF' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' },
  png: { mime: 'image/png', label: 'PNG' },
  jpg: { mime: 'image/jpeg', label: 'JPEG' },
  webp: { mime: 'image/webp', label: 'WebP' },
  gif: { mime: 'image/gif', label: 'GIF' },
  txt: { mime: 'text/plain; charset=utf-8', label: 'text' },
  // old binary Word and Excel files (forms/ole.mjs) and zips of documents (forms/zip.mjs): planned, not available yet
  // (PLANNED_KINDS: a form's config refuses them; kept here for the readers' own tests)
  doc: { mime: 'application/msword', label: 'Word 97-2003' },
  xls: { mime: 'application/vnd.ms-excel', label: 'Excel 97-2003' },
  zip: { mime: 'application/zip', label: 'zip' },
};
// what a form accepts when it does not say (no GIF: animated pictures are rarely a business's attachment)
export const DEFAULT_ACCEPT = ['pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'webp', 'txt'];
/** Kinds that come in a later release (archives and old Office files): a form cannot name them yet. */
export const PLANNED_KINDS = Object.freeze(['zip', 'doc', 'xls', 'ppt']);
/** The kinds a form may accept today. */
export const AVAILABLE_KINDS = Object.freeze(Object.keys(FILE_TYPES).filter((k) => !PLANNED_KINDS.includes(k)));
const OFFICE_KINDS = ['docx', 'xlsx', 'pptx'];

const starts = (buf, bytes) => bytes.every((b, i) => buf[i] === b);
const ascii = (buf, at, len) => buf.subarray(at, at + len).toString('latin1');
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/**
 * What a file is, from its bytes: {type: 'pdf'|…} or {type: null, why}. The name and the browser's Content-Type play no
 * part. `accept`: the kinds the field takes (by default those available today, AVAILABLE_KINDS): a zip or an old Office
 * file is opened only when the list names it, so a kind outside it is refused before any parsing; `inZip`: a file inside
 * a zip, where another archive is refused; `budget`: the XML an Office file may still have read (forms/office.mjs),
 * shared by the files of one zip.
 */
export function sniffFile(buf, { inZip = false, accept = AVAILABLE_KINDS, budget } = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { type: null, why: 'it is empty' };
  if (ascii(buf, 0, 5) === '%PDF-') return { type: 'pdf' };
  if (starts(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'png' };
  if (starts(buf, [0xff, 0xd8, 0xff])) return { type: 'jpg' };
  if (ascii(buf, 0, 6) === 'GIF87a' || ascii(buf, 0, 6) === 'GIF89a') return { type: 'gif' };
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 4) === 'WEBP') return { type: 'webp' };
  if (starts(buf, [0x50, 0x4b, 0x03, 0x04])) {
    const zip = accept.includes('zip') && !inZip;
    if (!zip && !accept.some((k) => OFFICE_KINDS.includes(k))) return { type: null, why: inZip ? 'it is an archive inside the archive' : 'its kind is not one this form takes' };
    const office = officeOf(buf, budget);
    if (!office.archive) return office;
    if (inZip) return { type: null, why: 'it is an archive inside the archive' };
    // (zipOf is reached only when the field's list names `zip`, which no form can do yet: PLANNED_KINDS)
    return zip ? zipOf(buf, (b, shared) => sniffFile(b, { inZip: true, budget: shared, accept }), { accept }) : { type: null, why: 'it is an archive, not a document' };
  }
  if (starts(buf, OLE)) {
    // (oleOf is reached only when the field's list names `doc` or `xls`, which no form can do yet: PLANNED_KINDS)
    if (!accept.includes('doc') && !accept.includes('xls')) return { type: null, why: 'it is an old Office file, which this form does not take' };
    return oleOf(buf);
  }
  // other archives and compressed files (rar, 7z, gzip, bzip2, xz, cab), told apart only to say so plainly
  if (ascii(buf, 0, 4) === 'Rar!' || starts(buf, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) || starts(buf, [0x1f, 0x8b]) || ascii(buf, 0, 3) === 'BZh' || starts(buf, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]) || ascii(buf, 0, 4) === 'MSCF') {
    return { type: null, why: inZip ? 'it is an archive inside the archive' : 'it is an archive of a kind this form does not take' };
  }
  // plain text: valid UTF-8 with no control characters (a NUL or an escape code is how a program or binary looks)
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    // markup (HTML, SVG, XML) and scripts are not "plain text", whatever the name says
    if (/^\s*(<|#!)/.test(text)) return { type: null, why: 'it looks like markup or a script, not plain text' };
    if (!CONTROL.test(text)) return { type: 'txt' };
  } catch {
    // not UTF-8
  }
  return { type: null, why: 'its kind is not one this form takes' };
}

/**
 * A file name that is safe to show and to give back as a download name: no folders, no control or direction-changing
 * characters, no dots in front, no extension (the kind found in the bytes gives the extension), at most 60 characters.
 */
export function fileBase(name) {
  let s = String(name ?? '').normalize('NFC');
  s = s.split(/[\\/]/).pop();
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
  s = s.replace(/[<>:"|?*`$%;&]/g, '').replace(/\s+/g, ' ').trim();
  // (the edges are trimmed with loops: `[.\s]+$` starts over at every dot and space of a long run)
  let from = 0;
  while (from < s.length && /[.\s]/.test(s[from])) from++;
  s = s.slice(from).replace(/\.[A-Za-z0-9]{1,8}$/, '');
  let to = s.length;
  while (to > 0 && /[.\s]/.test(s[to - 1])) to--;
  s = s.slice(0, to);
  s = [...s].slice(0, 60).join('').trim();
  return s || 'attachment';
}

/** "41 B", "12 KB", "1.2 MB". */
export function sizeWords(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / MB) * 10) / 10} MB`;
}

/** The words kept in the message for a file, and shown in the Inbox and the mail: "brief.pdf (PDF, 1.2 MB)". */
export const fileWords = (name, type, bytes, kept = true) => `${name}.${type} (${FILE_TYPES[type].label}, ${sizeWords(bytes)}${kept ? '' : ', not kept'})`;

/** A Content-Disposition for a download: attachment, an ASCII name and the UTF-8 one. */
export function dispositionOf(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

const ID = /^ff_[A-Za-z0-9_-]{8,40}$/;
// a file on disk with no row is an orphan only after this long (another server process may be about to commit its row)
const ORPHAN_MS = 10 * 60_000;

/**
 * The network a file's share of space is counted for: an IPv4 /24, but an IPv6 /48 (a server host hands out a /56 or a /48
 * to one customer, so counting /64s would let one of them take a share for each).
 */
export function shareNetOf(ip) {
  const n = netOf(ip);
  if (!n) return null;
  return n.includes(':') ? `${n.split(':').slice(0, 3).join(':')}::/48` : n;
}

export function createFormFiles(app) {
  const { db, config, clock } = app;
  const dir = path.join(config.dataDir, 'form-files');
  // a table of its own, like forms/leads.mjs: no schema version of its own
  db.exec(`CREATE TABLE IF NOT EXISTS form_files (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES form_messages(id) ON DELETE CASCADE,
    form TEXT NOT NULL,
    field TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS form_files_message ON form_files (message_id);
  CREATE INDEX IF NOT EXISTS form_files_form ON form_files (form, at);`);

  const fileOf = (id) => path.join(dir, id);

  return {
    dir,
    /** Bytes of files kept for this form since `since` (an ISO time). */
    bytesSince: (form, since) => Number(db.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM form_files WHERE form = ? AND at >= ?').get(form, since).n),
    /**
     * Write one file to the data folder under a new random id, and hash it. Done BEFORE the message's write transaction
     * (a big write never holds the database's lock); `record` lists it inside the transaction, and `undo` removes it when
     * the message is not kept. Returns the row without its message yet.
     */
    write({ form, field, name, type, data, at }) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const id = newId('ff');
      fs.writeFileSync(fileOf(id), data, { mode: 0o600, flag: 'wx' });
      return { id, form, field, name, type, bytes: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex'), at };
    },
    /** List a written file with its message (inside the message's transaction: a quick insert). */
    record(messageId, row) {
      db.prepare('INSERT INTO form_files (id, message_id, form, field, name, type, bytes, sha256, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, messageId, row.form, row.field, row.name, row.type, row.bytes, row.sha256, row.at);
      return { ...row, message_id: messageId };
    },
    /** write + record in one go, for a caller that has no transaction to keep short. */
    store({ messageId, ...file }) {
      const row = this.write(file);
      return this.record(messageId, row);
    },
    /** Bytes of files kept for this form since `since` from one address. */
    bytesFrom: (form, since, ip) => Number(db.prepare('SELECT COALESCE(SUM(f.bytes), 0) AS n FROM form_files f JOIN form_messages m ON m.id = f.message_id WHERE f.form = ? AND f.at >= ? AND m.ip = ?').get(form, since, ip).n),
    /** Bytes of files kept for this form since `since` from one network (shareNetOf: an IPv4 /24, an IPv6 /48). */
    bytesFromNet(form, since, net) {
      let n = 0;
      for (const r of db.prepare('SELECT m.ip AS ip, f.bytes AS bytes FROM form_files f JOIN form_messages m ON m.id = f.message_id WHERE f.form = ? AND f.at >= ? AND m.ip IS NOT NULL').all(form, since)) if (shareNetOf(r.ip) === net) n += Number(r.bytes);
      return n;
    },
    /** Free space on the data folder's disk, 0 to 1 (1 when the system does not say). */
    freeShare() {
      try {
        const s = fs.statfsSync(config.dataDir);
        return s.blocks ? s.bavail / s.blocks : 1;
      } catch {
        return 1;
      }
    },
    /**
     * Remove the files (disk and rows) of a form kept before `before` (an ISO time): a file is kept for a while, not for
     * ever, though its message stays. Returns the messages that lost one: [{message_id, name, type}].
     */
    expire(form, before) {
      const rows = db.prepare('SELECT id, message_id, name, type FROM form_files WHERE form = ? AND at < ?').all(form, before);
      for (const r of rows) {
        if (ID.test(r.id)) fs.rmSync(fileOf(r.id), { force: true });
        db.prepare('DELETE FROM form_files WHERE id = ?').run(r.id);
      }
      return rows;
    },
    /** Remove files written by a transaction that did not commit. */
    undo(ids) {
      for (const id of ids) fs.rmSync(fileOf(id), { force: true });
    },
    /** A message's files, in the order they were stored. */
    list: (messageId) => db.prepare('SELECT * FROM form_files WHERE message_id = ? ORDER BY rowid').all(messageId),
    /** One file of this message, or null (the id is checked before it is used anywhere). */
    get: (messageId, id) => (ID.test(String(id)) ? db.prepare('SELECT * FROM form_files WHERE id = ? AND message_id = ?').get(String(id), String(messageId)) ?? null : null),
    /** The bytes of a stored file, or null when the file is gone from the disk. */
    read(row) {
      if (!ID.test(row.id)) return null;
      try {
        return fs.readFileSync(fileOf(row.id));
      } catch {
        return null;
      }
    },
    /**
     * Remove the files (disk and rows) of the messages a condition on form_messages picks, before those messages are
     * deleted: `removeWhere('id = ?', id)`. Returns how many.
     */
    removeWhere(where, ...args) {
      const rows = db.prepare(`SELECT id FROM form_files WHERE message_id IN (SELECT id FROM form_messages WHERE ${where})`).all(...args);
      for (const r of rows) if (ID.test(r.id)) fs.rmSync(fileOf(r.id), { force: true });
      if (rows.length) db.prepare(`DELETE FROM form_files WHERE message_id IN (SELECT id FROM form_messages WHERE ${where})`).run(...args);
      return rows.length;
    },
    /**
     * Housekeeping, after any way a message can go (a person deleting it, keepDays, the sweep): rows whose message is
     * gone, then files on disk with no row (older than ten minutes). Returns how many files went.
     */
    sweep(now = clock()) {
      db.prepare('DELETE FROM form_files WHERE message_id NOT IN (SELECT id FROM form_messages)').run();
      let gone = 0;
      let names = [];
      try {
        names = fs.readdirSync(dir);
      } catch {
        return 0;
      }
      const known = new Set(db.prepare('SELECT id FROM form_files').all().map((r) => r.id));
      for (const n of names) {
        if (known.has(n)) continue;
        const file = fileOf(n);
        try {
          const st = fs.statSync(file);
          if (!st.isFile() || now - st.mtimeMs < ORPHAN_MS) continue;
          fs.rmSync(file, { force: true });
          gone++;
        } catch {
          // gone already
        }
      }
      return gone;
    },
  };
}
