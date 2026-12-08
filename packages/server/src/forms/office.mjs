// Is this zip an Office document (docx, xlsx, pptx) and nothing that runs or reaches out? (forms/files.mjs)
// Read with a small zip reader of its own that sees EVERY name in the file's central directory (the media zip reader
// leaves out dot-named entries, which is exactly where a hidden program would sit). Nothing is unpacked except the small
// `.rels` files, which say what each part is and where it points: those are read to find
//   - a macro by what the relationship says it is (vbaProject), whatever the part is called;
//   - embedded objects and packages, ActiveX, and any `embeddings/` folder;
//   - a link to somewhere else that Word, Excel or PowerPoint follows when the file is opened (an attached template, an
//     OLE link, a frame, a sub-document, an external workbook, a picture fetched from a web address): only a plain
//     hyperlink may leave the file.
// The .rels files are read with a real XML reader (entities decoded, attributes read as attributes, UTF-16 by its
// byte-order mark or refused), never with a pattern over the raw text, which character references, a decoy `Type` in
// another attribute or a `>` inside a value could all fool; a part that does not parse is a refusal. A DDE field in a
// Word part (a way to run a command when the document is opened) is refused.
// Not a virus scan: the team still opens attachments as it would any attachment.
import zlib from 'node:zlib';
import { parse as parseXml } from '../media/svg.mjs';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 5000;
const MAX_RELS = 300;
const MAX_REL_BYTES = 1024 * 1024;
const MAX_REL_TOTAL = 8 * 1024 * 1024;
const MAX_WORD_TOTAL = 32 * 1024 * 1024;

/** Every entry of a zip: [{name, flags, method, csize, usize, local}], or null when it is damaged or not a plain zip. */
export function listZip(buf) {
  if (buf.length < 22) return null;
  const tailAt = Math.max(0, buf.length - 22 - 0xffff);
  let end = -1;
  for (let i = buf.length - 22; i >= tailAt; i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = buf.readUInt16LE(end + 10);
  const cdSize = buf.readUInt32LE(end + 12);
  const cdAt = buf.readUInt32LE(end + 16);
  if (count === 0xffff || cdAt === 0xffffffff || count > MAX_ENTRIES || cdAt + cdSize > buf.length) return null;
  const out = [];
  let at = cdAt;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cdAt + cdSize || buf.readUInt32LE(at) !== CENTRAL) return null;
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const csize = buf.readUInt32LE(at + 20);
    const usize = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    if (csize === 0xffffffff || usize === 0xffffffff || at + 46 + nameLen > buf.length) return null;
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    out.push({ name, flags, method, csize, usize, local });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** One entry's bytes (at most `max`), or null when it cannot be read plainly. */
function bytesOf(buf, e, max) {
  if (e.flags & 1 || e.usize > max || e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) return null;
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const data = buf.subarray(start, start + e.csize);
  if (data.length !== e.csize) return null;
  try {
    if (e.method === 0) return data;
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: max });
  } catch {
    return null;
  }
  return null;
}

/** The text of an XML part: UTF-8, or UTF-16 by its byte-order mark; anything else with NUL bytes is refused (null). */
function textOf(data) {
  try {
    if (data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString('utf16le');
    if (data[0] === 0xfe && data[1] === 0xff) return Buffer.from(data.subarray(2)).swap16().toString('utf16le');
    if (data.includes(0)) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\ufeff/, '');
  } catch {
    return null;
  }
}
// XML white space (space, tab, line feed, carriage return), by char code
const isWs = (c) => c === 32 || c === 9 || c === 10 || c === 13;
const localName = (n) => n.slice(n.indexOf(':') + 1);

// DDE or DDEAUTO as a word of a field's text (after character references are decoded and the runs of one field joined)
const DDE = /(^|[^A-Za-z])DDE(AUTO)?([^A-Za-z]|$)/i;
const decodeRefs = (t) => t.replace(/&#(x[0-9a-fA-F]{1,6}|[0-9]{1,7});|&(amp|lt|gt|quot|apos);/g, (m, num, name) => (name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name] : String.fromCodePoint(Math.min(0x10ffff, num[0] === 'x' ? Number.parseInt(num.slice(1), 16) : Number.parseInt(num, 10)))));

/**
 * Does a part of a Word document hold a DDE field (a command that runs when the document is opened and its fields are
 * updated)? One pass over the text with indexOf, never a pattern that can start over at every tag (a part of `<w:instrText `
 * repeated was quadratic): the text of a field's `instrText` runs is joined (so "DD" and "EAUTO" in two runs are one
 * word), character references are decoded, and a field is the text between two `fldChar` marks. A `fldSimple`'s `instr`
 * attribute is read the same way. Returns true, false, or null when the part is not plain tags (a tag with no end, CDATA):
 * the caller refuses it.
 */
export function hasDde(text) {
  if (text.includes('<![CDATA[')) return null;
  const n = text.length;
  let at = 0;
  // one instruction per open field: a field's instrText runs are joined (Word joins them, so "DD" and "EAUTO" in two runs,
  // or on both sides of a nested field, are one word); a nested field has its own, tested when it ends
  const open = [];
  let loose = ''; // instrText outside any field marks
  let inInstr = false;
  const isDde = (t) => t !== '' && DDE.test(decodeRefs(t));
  while (at < n) {
    const lt = text.indexOf('<', at);
    if (inInstr) {
      const t = text.slice(at, lt < 0 ? n : lt);
      if (open.length) open[open.length - 1] += t;
      else loose += t;
    }
    if (lt < 0) break;
    // a comment or processing instruction ends at its own end mark: a quote inside it means nothing
    if (text.startsWith('<!--', lt) || text.startsWith('<?', lt)) {
      const close = text.startsWith('<!--', lt) ? text.indexOf('-->', lt + 4) : text.indexOf('?>', lt + 2);
      if (close < 0) return null;
      at = close + (text[close] === '-' ? 3 : 2);
      continue;
    }
    // an element tag ends at the first ">" outside quotes: a ">" is allowed inside an attribute value ("calc > nul")
    let gt = -1;
    let quote = '';
    for (let i = lt + 1; i < n; i++) {
      const c = text[i];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') {
        gt = i;
        break;
      }
    }
    if (gt < 0) return null;
    at = gt + 1;
    const tag = text.slice(lt + 1, gt);
    // (a Word part never has a DOCTYPE, an entity or any other <! than a comment: such a part is refused)
    if (tag.startsWith('!')) return null;
    const closing = tag.startsWith('/');
    let e = closing ? 1 : 0;
    while (e < tag.length && !isWs(tag.charCodeAt(e)) && tag.charCodeAt(e) !== 47) e++;
    const name = localName(tag.slice(closing ? 1 : 0, e));
    if (name === 'instrText') inInstr = !closing && !tag.endsWith('/');
    else if (name === 'fldChar') {
      inInstr = false;
      // fldCharType under two prefixes that disagree could fake an end: refused
      const kinds = new Set(attrsOf(tag, e).fldCharType ?? []);
      if (kinds.size > 1) return null;
      const [kind] = kinds;
      if (kind === 'begin') open.push('');
      else if (kind === 'end' && open.length && isDde(open.pop())) return true;
    } else if (name === 'fldSimple' && !closing) {
      // its instr is tested on its own, and never touches the field around it
      // (every instr in the tag, whatever its prefix)
      if ((attrsOf(tag, e).instr ?? []).some(isDde)) return true;
    }
  }
  // runs with no field marks around them, or fields that never end
  return isDde(loose) || open.some(isDde);
}

/**
 * The attributes of one element tag, read in order as name=value pairs (so a value is never searched for a name), by local
 * name, every value kept (w:instr and x:instr are both read): {instr: ['…']}. One pass, char codes compared, no patterns.
 * `from` is where the element's name ends.
 */
function attrsOf(tag, from) {
  const out = {};
  const n = tag.length;
  let p = from;
  while (p < n) {
    while (p < n && (isWs(tag.charCodeAt(p)) || tag.charCodeAt(p) === 47)) p++;
    const s = p;
    while (p < n && !isWs(tag.charCodeAt(p)) && tag.charCodeAt(p) !== 61 && tag.charCodeAt(p) !== 47) p++;
    const key = tag.slice(s, p);
    while (p < n && isWs(tag.charCodeAt(p))) p++;
    if (tag[p] !== '=') {
      if (p === s) p++;
      continue;
    }
    p++;
    while (p < n && isWs(tag.charCodeAt(p))) p++;
    let value;
    const q = tag[p];
    if (q === '"' || q === "'") {
      const close = tag.indexOf(q, p + 1);
      const stop = close < 0 ? n : close;
      value = tag.slice(p + 1, stop);
      p = stop + 1;
    } else {
      const v0 = p;
      while (p < n && !isWs(tag.charCodeAt(p))) p++;
      value = tag.slice(v0, p);
    }
    const local = localName(key);
    if (key) (out[local] ??= []).push(value);
  }
  return out;
}
/** Every Relationship element of a parsed .rels, wherever it sits: [{type, external}], or null when it is not a .rels. */
function relationshipsOf(root) {
  if (localName(root.name) !== 'Relationships') return null;
  const out = [];
  const walk = (n) => {
    for (const c of n.children) {
      if (typeof c === 'string') continue;
      if (localName(c.name) === 'Relationship') {
        const get = (k) => c.attrs.find(([a]) => a === k)?.[1] ?? '';
        out.push({ type: get('Type').trim(), external: get('TargetMode').trim().toLowerCase() === 'external' });
      }
      walk(c);
    }
  };
  walk(root);
  return out;
}

// part names that are never "a document": programs, macros, ActiveX, embedded objects, other binary parts. The binary
// printer settings Office writes itself are the one `.bin` that is plain
const BAD_NAME = /(^|\/)embeddings\/|oleObject|activeX|vbaProject|\.(exe|dll|scr|com|bat|cmd|ps1|vbs|js|jse|wsf|msi|jar|lnk|hta|sh|py|pl|dat|ole)$|(^|\/)\.\.(\/|$)|^\/|[\\\u0000-\u001f]/i;
const SAFE_BIN = /(^|\/)printerSettings\/[^/]+\.bin$/i;
// what a relationship may be, by its Type (the last part of the URI)
const BAD_TYPE = /\/(vbaProject|vbaData|oleObject|package|activeXControl|activeXControlBinary|ocxControl|macroSheet|dialogSheet|attachedTemplate|frame|subDocument|externalLink|externalLinkPath)$/i;

/**
 * {type: 'docx' | 'xlsx' | 'pptx'} for a plain Office document, or {type: null, why} in words (what it holds or does).
 */
export function officeOf(buf) {
  const entries = listZip(buf);
  if (!entries) return { type: null, why: 'it is a damaged zip file' };
  const names = new Set(entries.map((e) => e.name));
  if (!names.has('[Content_Types].xml')) return { type: null, why: 'it is an archive, not a document' };
  const type = names.has('word/document.xml') ? 'docx' : names.has('xl/workbook.xml') ? 'xlsx' : names.has('ppt/presentation.xml') ? 'pptx' : null;
  if (!type) return { type: null, why: 'it is an archive, not a document' };
  if (entries.some((e) => e.flags & 1)) return { type: null, why: 'it is encrypted' };
  for (const e of entries) {
    if (BAD_NAME.test(e.name) || (/\.bin$/i.test(e.name) && !SAFE_BIN.test(e.name))) return { type: null, why: 'it holds macros, embedded objects or programs' };
  }
  const rels = entries.filter((e) => /\.rels$/i.test(e.name));
  if (rels.length > MAX_RELS) return { type: null, why: 'it has too many relationship parts' };
  let total = 0;
  for (const e of rels) {
    const data = bytesOf(buf, e, MAX_REL_BYTES);
    total += data?.length ?? 0;
    if (!data || total > MAX_REL_TOTAL) return { type: null, why: 'a relationship part cannot be read' };
    const text = textOf(data);
    let list = null;
    try {
      list = text === null ? null : relationshipsOf(parseXml(text));
    } catch {
      list = null;
    }
    if (!list) return { type: null, why: 'a relationship part cannot be read as plain XML' };
    for (const r of list) {
      if (BAD_TYPE.test(r.type)) return { type: null, why: 'it holds macros, embedded objects or a link to a template or another file' };
      if (r.external && !/\/hyperlink$/i.test(r.type)) return { type: null, why: 'it reaches out to another address when opened' };
    }
  }
  // a DDE field runs a command when the document is opened and its fields updated
  let words = 0;
  for (const e of entries.filter((x) => /^word\/[^/]+\.xml$/i.test(x.name))) {
    const data = bytesOf(buf, e, 16 * 1024 * 1024);
    words += data?.length ?? 0;
    if (!data || words > MAX_WORD_TOTAL) return { type: null, why: 'a part of the document cannot be read' };
    const t = textOf(data);
    if (t === null) return { type: null, why: 'a part of the document cannot be read as plain XML' };
    const dde = hasDde(t);
    if (dde === null) return { type: null, why: 'a part of the document cannot be read as plain XML' };
    if (dde) return { type: null, why: 'it holds a DDE field (a command that runs when the document is opened)' };
  }
  return { type };
}
