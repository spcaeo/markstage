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

/**
 * Every entry of a zip: [{name, flags, method, csize, usize, local, madeBy, attrs, extraAt, extraLen}], or null when it is
 * damaged or not a plain zip. `madeBy` and `attrs` say what the entry is on the system that made it (a link, a folder);
 * `extraAt`/`extraLen` where its extra fields are in the central directory.
 */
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
    if (at + 46 + nameLen + extraLen > cdAt + cdSize) return null;
    out.push({ name, flags, method, csize, usize, local, crc: buf.readUInt32LE(at + 16), madeBy: buf.readUInt16LE(at + 4), attrs: buf.readUInt32LE(at + 38), extraAt: at + 46 + nameLen, extraLen });
    at += 46 + nameLen + extraLen + commentLen;
  }
  // where the directory and the end record are, for a reader that checks the whole file is laid out plainly (forms/zip.mjs)
  out.layout = { cdAt, cdSize, cdEnd: at, eocdAt: end, commentLen: buf.readUInt16LE(end + 20), disk: buf.readUInt16LE(end + 4), cdDisk: buf.readUInt16LE(end + 6), onDisk: buf.readUInt16LE(end + 8), count };
  return out;
}

/** One entry's bytes (at most `max`), or null when it cannot be read plainly. */
function bytesOf(buf, e, max) {
  if (e.flags & 1 || e.usize > max || e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) return null;
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const data = buf.subarray(start, start + e.csize);
  if (data.length !== e.csize) return null;
  try {
    if (e.method === 0) return e.csize === e.usize ? data : null;
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: max });
  } catch {
    return null;
  }
  return null;
}

/** The text of an XML part: UTF-8, or UTF-16 by its byte-order mark; anything else with NUL bytes is refused (null). */
function textOf(data) {
  let text;
  try {
    if (data[0] === 0xff && data[1] === 0xfe) text = data.subarray(2).toString('utf16le');
    else if (data[0] === 0xfe && data[1] === 0xff) text = Buffer.from(data.subarray(2)).swap16().toString('utf16le');
    else if (data.includes(0)) return null;
    else text = new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\ufeff/, '');
  } catch {
    return null;
  }
  // a NUL is never XML (UTF-32 read as UTF-16 is full of them), and an Office package's parts are UTF-8 or UTF-16 only:
  // a part declaring another encoding (UTF-7 hides "+AEQ-DEAUTO") would read differently in another reader
  if (text.includes('\0')) return null;
  if (text.startsWith('<?xml')) {
    const end = text.indexOf('?>');
    const decl = text.slice(0, end < 0 ? 300 : Math.min(end, 300));
    const enc = /\sencoding\s*=\s*["']([^"']*)["']/.exec(decl);
    if (enc && !/^utf-?(8|16)$/i.test(enc[1].trim())) return null;
  }
  return text;
}
// XML white space (space, tab, line feed, carriage return), by char code
const isWs = (c) => c === 32 || c === 9 || c === 10 || c === 13;
const localName = (n) => n.slice(n.indexOf(':') + 1);

// DDE or DDEAUTO as a word of a field's text (after character references are decoded and the runs of one field joined)
const DDE = /(^|[^A-Za-z])DDE(AUTO)?([^A-Za-z]|$)/i;
// fields that run a command, or fetch from another address when the document is opened or its fields are updated
export const BAD_FIELDS = new Set(['DDE', 'DDEAUTO', 'INCLUDEPICTURE', 'INCLUDETEXT', 'INCLUDE', 'LINK', 'IMPORT', 'RD', 'DATABASE']);
const FIELD_MARKS = new Set(['begin', 'separate', 'end']);
const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
/**
 * A field's name as Word reads it: the first run of letters of its instruction, in capitals (so `INCLUDEPICTURE"http://…"`
 * and `includepicture\d "…"` both name INCLUDEPICTURE). One pass with char codes.
 */
export function fieldName(instr) {
  let i = 0;
  while (i < instr.length && !isLetter(instr.charCodeAt(i))) i++;
  let j = i;
  while (j < instr.length && isLetter(instr.charCodeAt(j))) j++;
  return instr.slice(i, j).toUpperCase();
}
/** What is wrong with one field's instruction: 'dde', 'fetch' (with the field's name), or null. */
function instrRisk(instr) {
  const t = decodeRefs(instr);
  const name = fieldName(t);
  if (name === 'DDE' || name === 'DDEAUTO' || DDE.test(t)) return { risk: 'dde' };
  if (BAD_FIELDS.has(name)) return { risk: 'fetch', name };
  return null;
}
const decodeRefs = (t) => t.replace(/&#(x[0-9a-fA-F]{1,6}|[0-9]{1,7});|&(amp|lt|gt|quot|apos);/g, (m, num, name) => (name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name] : String.fromCodePoint(Math.min(0x10ffff, num[0] === 'x' ? Number.parseInt(num.slice(1), 16) : Number.parseInt(num, 10)))));

/**
 * What a part of a Word document's fields would do: null when nothing is wrong, {risk: 'dde'} (a command that runs when
 * the document is opened and its fields are updated), {risk: 'fetch', name} (INCLUDEPICTURE, INCLUDETEXT, INCLUDE, LINK
 * or IMPORT: it fetches from another address), {risk: 'nested'} (a field inside another field's instruction, whose
 * result Word puts into the instruction, so "DD" + a QUOTE field + "EAUTO" is a DDEAUTO no text shows), or
 * {risk: 'unreadable'} when the part is not plain tags (a tag with no end, CDATA): the caller refuses it.
 * One pass over the text with indexOf, never a pattern that can start over at every tag (a part of `<w:instrText `
 * repeated was quadratic): the text of a field's `instrText` runs is joined (so "DD" and "EAUTO" in two runs are one
 * word), character references are decoded, and a field is the text between its `fldChar` marks: begin, separate, end.
 * A `fldSimple`'s `instr` attribute is read the same way.
 */
// the namespaces Word reads field marks in (transitional and strict), and markup compatibility's
const W_MAIN = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
const PLAIN_FRAME = Object.freeze({ undo: [], unIgnore: [], ignored: false, branch: false });
const FIELD_PARTS = new Set(['fldChar', 'instrText', 'delInstrText', 'fldSimple']);
const prefixOf = (qname) => {
  const i = qname.indexOf(':');
  return i < 0 ? '' : qname.slice(0, i);
};

export function fieldRisk(text) {
  if (text.includes('<![CDATA[')) return { risk: 'unreadable' };
  const n = text.length;
  let at = 0;
  // namespaces as Word reads them, scoped to the element that declares them (undone when it closes). A field mark counts
  // only in the Word namespace (its element and its fldCharType or instr attribute): the same name in another namespace,
  // or inside an element whose namespace mc:Ignorable names (Word drops it, whatever prefix it is written with), could
  // fake an end Word never sees, so it makes the part unreadable
  const bound = new Map(); // prefix -> namespace, as it stands at this point
  const ignorable = new Map(); // namespace named in mc:Ignorable -> how many open scopes name it
  const stack = []; // open elements: {undo, unIgnore, ignored, branch}
  let ignoredAbove = 0;
  // each mc:AlternateContent, mc:Choice and mc:Fallback is a sealed scope (Word reads only one branch, and may skip a
  // stray child): a field begun outside may not be separated, ended or given instruction text inside, and a field begun
  // inside must end there
  const branches = []; // open.length at the start of each open branch
  const undoScope = (frame) => {
    for (const [pre, uri] of frame.undo) uri === undefined ? bound.delete(pre) : bound.set(pre, uri);
    for (const uri of frame.unIgnore) ignorable.get(uri) > 1 ? ignorable.set(uri, ignorable.get(uri) - 1) : ignorable.delete(uri);
  };
  const inWord = (qname) => W_MAIN.has(bound.get(prefixOf(qname)));
  // the values of one Word attribute (fldCharType, instr) of a tag: in the Word namespace only; the same name under any
  // other prefix, or none (an attribute with no prefix has no namespace), makes the part unreadable (null)
  const wordAttr = (tag, from, local) => {
    const out = [];
    for (const [key, value] of attrList(tag, from)) {
      if (localName(key) !== local) continue;
      if (!key.includes(':') || !inWord(key)) return null;
      out.push(value);
    }
    return out;
  };
  // the open fields: their instrText runs (joined as Word joins them) and whether their instruction part has ended
  const open = [];
  const loose = []; // instrText outside any field marks
  let inInstr = false;
  const inInstruction = () => open.length > 0 && !open[open.length - 1].separated;
  while (at < n) {
    const lt = text.indexOf('<', at);
    if (inInstr) {
      const t = text.slice(at, lt < 0 ? n : lt);
      (open.length ? open[open.length - 1].instr : loose).push(t);
    }
    if (lt < 0) break;
    // a comment or processing instruction ends at its own end mark: a quote inside it means nothing
    if (text.startsWith('<!--', lt) || text.startsWith('<?', lt)) {
      const close = text.startsWith('<!--', lt) ? text.indexOf('-->', lt + 4) : text.indexOf('?>', lt + 2);
      if (close < 0) return { risk: 'unreadable' };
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
    if (gt < 0) return { risk: 'unreadable' };
    at = gt + 1;
    const tag = text.slice(lt + 1, gt);
    // (a Word part never has a DOCTYPE, an entity or any other <! than a comment: such a part is refused)
    if (tag.startsWith('!')) return { risk: 'unreadable' };
    const closing = tag.startsWith('/');
    const selfClosing = !closing && tag.endsWith('/');
    let e = closing ? 1 : 0;
    while (e < tag.length && !isWs(tag.charCodeAt(e)) && tag.charCodeAt(e) !== 47) e++;
    const qname = tag.slice(closing ? 1 : 0, e);
    // (every element has a name: "<>" or "< a>" is not XML)
    if (qname === '') return { risk: 'unreadable' };
    const name = localName(qname);
    const isBranch = name === 'AlternateContent' || name === 'Choice' || name === 'Fallback';
    if (closing) {
      const frame = stack.pop();
      if (frame) {
        undoScope(frame);
        if (frame.ignored) ignoredAbove--;
        if (frame.branch && branches.pop() !== open.length) return { risk: 'unreadable' };
      }
      if (name === 'instrText' || name === 'delInstrText') inInstr = false;
      continue;
    }
    // an instruction is plain text: an element inside one (an ignorable one Word removes, an mc:AlternateContent whose
    // branch Word picks) would change the word Word reads, "DD<x:j>Z</x:j>EAUTO" being a DDEAUTO to Word
    if (inInstr) return { risk: 'unreadable' };
    // (most elements declare nothing: they share one empty frame, so millions of plain tags cost no memory)
    const declares = tag.includes('xmlns') || tag.includes('Ignorable');
    const ignoredHere = ignorable.size > 0 && ignorable.has(bound.get(prefixOf(qname)));
    const frame = declares || ignoredHere || isBranch ? { undo: [], unIgnore: [], ignored: false, branch: isBranch } : PLAIN_FRAME;
    if (declares) {
      const attrs = attrList(tag, e);
      for (const [key, value] of attrs) {
        if (key !== 'xmlns' && !key.startsWith('xmlns:')) continue;
        const pre = key === 'xmlns' ? '' : key.slice(6);
        frame.undo.push([pre, bound.get(pre)]);
        bound.set(pre, decodeRefs(value).trim());
      }
      // (Ignorable names prefixes; Word ignores by the namespace each one stands for here)
      for (const [key, value] of attrs) {
        if (localName(key) !== 'Ignorable' || key.startsWith('xmlns')) continue;
        for (const pre of decodeRefs(value).split(/[ \t\r\n]+/)) {
          const uri = pre && bound.get(pre);
          if (!uri) continue;
          ignorable.set(uri, (ignorable.get(uri) ?? 0) + 1);
          frame.unIgnore.push(uri);
        }
      }
    }
    const ignored = frame !== PLAIN_FRAME && ignorable.has(bound.get(prefixOf(qname)));
    if (frame !== PLAIN_FRAME) frame.ignored = ignored;
    if (FIELD_PARTS.has(name) && (!inWord(qname) || ignored || ignoredAbove > 0)) return { risk: 'unreadable' };
    if (selfClosing) undoScope(frame);
    else {
      stack.push(frame);
      if (ignored) ignoredAbove++;
      if (isBranch) branches.push(open.length);
    }
    const crossesBranch = () => branches.length > 0 && open.length <= branches[branches.length - 1];
    // (tracked-deleted instruction text is still read by Word: it counts the same)
    if (name === 'instrText' || name === 'delInstrText') {
      if (inInstruction() && crossesBranch()) return { risk: 'unreadable' };
      inInstr = !selfClosing;
    } else if (name === 'fldChar') {
      inInstr = false;
      // fldCharType under two prefixes that disagree could fake an end: refused
      // (decoded as any XML reader does: "&#98;egin" is a begin to Word; anything but the three plain words is refused)
      const types = wordAttr(tag, e, 'fldCharType');
      if (!types) return { risk: 'unreadable' };
      const kinds = new Set(types.map(decodeRefs));
      if (kinds.size !== 1 || [...kinds].some((k) => !FIELD_MARKS.has(k))) return { risk: 'unreadable' };
      const [kind] = kinds;
      if ((kind === 'separate' || kind === 'end') && crossesBranch()) return { risk: 'unreadable' };
      if (kind === 'begin') {
        if (inInstruction()) return { risk: 'nested' };
        open.push({ instr: [], separated: false });
      } else if (kind === 'separate' && open.length) open[open.length - 1].separated = true;
      else if (kind === 'end' && open.length) {
        const r = instrRisk(open.pop().instr.join(''));
        if (r) return r;
      }
    } else if (name === 'fldSimple') {
      // a simple field inside a field's instruction is a nested field too
      if (inInstruction()) return { risk: 'nested' };
      // its instr is tested on its own, and never touches the field around it (in the Word namespace only)
      const instrs = wordAttr(tag, e, 'instr');
      if (!instrs) return { risk: 'unreadable' };
      for (const instr of instrs) {
        const r = instrRisk(instr);
        if (r) return r;
      }
    }
  }
  // runs with no field marks around them, or fields that never end
  for (const f of [{ instr: loose }, ...open]) {
    const r = instrRisk(f.instr.join(''));
    if (r) return r;
  }
  return null;
}

/** The attributes of one element tag as [name, value] pairs, in order, names as written (with their prefix). One pass. */
function attrList(tag, from) {
  const out = [];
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
    if (key) out.push([key, value]);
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
        out.push({ type: get('Type').trim(), target: get('Target').trim(), external: get('TargetMode').trim().toLowerCase() === 'external' });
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
const BAD_TYPE = /\/(aFChunk|vbaProject|vbaData|oleObject|package|activeXControl|activeXControlBinary|ocxControl|macroSheet|dialogSheet|attachedTemplate|frame|subDocument|externalLink|externalLinkPath)$/i;

/**
 * Could this part be XML? Its first bytes are looked at (from at most 4 KB of packed bytes): XML starts, after an optional byte-order
 * mark and white space, with "<" in UTF-8, UTF-16 or UTF-32 (or "Lo" in EBCDIC). A picture or a font cannot, so it is
 * not read; a part that cannot be looked at counts as XML (and is then read whole, or refused).
 */
function mayBeXml(buf, e, budget) {
  if (e.usize === 0) return false;
  let head;
  try {
    if (e.flags & 1 || e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) return true;
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.csize);
    if (e.method === 0) head = data.subarray(0, 4096);
    else if (e.method === 8) {
      // a growing piece of the packed bytes, until there are enough unpacked ones to look at (a small piece can only
      // unpack to so much, so a picture that packs well never costs more than a little)
      // (each look is counted against the file's budget, so many entries over one packed stream cost no more than reading)
      // (16 packed bytes unpack to at most about 16 KB, so most looks cost little; a look that would unpack more than
      // PEEK_MAX stops there and is counted in full)
      // (looks have their own budget, apart from the text read: a file of many pictures that pack well, which unpack
      // tens of KB from a few bytes, is a real file and must not use up the reading budget)
      for (const k of [16, 24, 32, 48, 64, 256, 1024, 4096]) {
        if (budget.peek < 0) return true;
        try {
          head = zlib.inflateRawSync(data.subarray(0, k), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: PEEK_MAX });
        } catch (err) {
          budget.peek -= PEEK_MAX;
          throw err;
        }
        budget.peek -= head.length;
        if (head.length >= 64 || k >= data.length) break;
      }
    }
  } catch {
    return true;
  }
  if (!head) return true;
  // UTF-32, either way round, is XML that textOf then refuses
  if ((head[0] === 0 && head[1] === 0 && head[2] === 0xfe && head[3] === 0xff) || (head[0] === 0xff && head[1] === 0xfe && head[2] === 0 && head[3] === 0)) return true;
  let i = 0;
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) i = 3;
  else if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) i = 2;
  // white space and the zero bytes of UTF-16 and UTF-32
  while (i < head.length && (head[i] === 0 || head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d)) i++;
  if (i >= head.length) return true;
  return head[i] === 0x3c || (head[i] === 0x4c && head[i + 1] === 0x6f);
}

// the most a look at a part's first bytes unpacks
const PEEK_MAX = 64 * 1024;
// the most all looks at first bytes unpack for one file (about a tenth of a second at worst)
const MAX_PEEK_TOTAL = 128 * 1024 * 1024;

const MAIN_PART = { docx: 'word/document.xml', xlsx: 'xl/workbook.xml', pptx: 'ppt/presentation.xml' };

/** The most XML read to check one Office file: its relationship parts, and its Word parts (DDE). */
export const officeBudget = () => ({ rels: MAX_REL_TOTAL, words: MAX_WORD_TOTAL, peek: MAX_PEEK_TOTAL });

/**
 * {type: 'docx' | 'xlsx' | 'pptx'} for a plain Office document, or {type: null, why} in words (what it holds or does);
 * `archive: true` with it when the zip is not an Office document at all (a plain zip, forms/zip.mjs). `budget` is how much
 * XML may still be read ({rels, words} in bytes, used up as it is read): its own for a file sent alone, one shared by every
 * Office file in a zip (forms/zip.mjs), so a zip of many copies of one document costs no more than one.
 */
export function officeOf(buf, budget = officeBudget()) {
  const entries = listZip(buf);
  if (!entries) return { type: null, why: 'it is a damaged zip file' };
  const names = new Set(entries.map((e) => e.name));
  if (!names.has('[Content_Types].xml')) return { type: null, why: 'it is an archive, not a document', archive: true };
  const type = names.has('word/document.xml') ? 'docx' : names.has('xl/workbook.xml') ? 'xlsx' : names.has('ppt/presentation.xml') ? 'pptx' : null;
  if (!type) return { type: null, why: 'it is an archive, not a document', archive: true };
  if (entries.some((e) => e.flags & 1)) return { type: null, why: 'it is encrypted' };
  for (const e of entries) {
    if (BAD_NAME.test(e.name) || (/\.bin$/i.test(e.name) && !SAFE_BIN.test(e.name))) return { type: null, why: 'it holds macros, embedded objects or programs' };
  }
  const rels = entries.filter((e) => /\.rels$/i.test(e.name));
  if (rels.length > MAX_RELS) return { type: null, why: 'it has too many relationship parts' };
  for (const e of rels) {
    if (e.usize > budget.rels) return { type: null, why: 'its relationship parts are more than Markstage reads to check a file' };
    const data = bytesOf(buf, e, Math.min(MAX_REL_BYTES, budget.rels));
    if (!data) return { type: null, why: 'a relationship part cannot be read' };
    budget.rels -= data.length;
    const text = textOf(data);
    let list = null;
    try {
      list = text === null ? null : relationshipsOf(parseXml(text));
    } catch {
      list = null;
    }
    if (!list) return { type: null, why: 'a relationship part cannot be read as plain XML' };
    // the package's main part is where Word, Excel and PowerPoint look for it, and the only place: a .rels that points at
    // another part would show text Markstage never read
    if (e.name.toLowerCase() === '_rels/.rels') {
      const main = list.filter((r) => /\/officeDocument$/i.test(r.type));
      if (main.length !== 1 || main[0].target.replace(/^\//, '') !== MAIN_PART[type]) return { type: null, why: 'its main part is not where an Office document keeps it' };
    }
    for (const r of list) {
      if (BAD_TYPE.test(r.type)) return { type: null, why: 'it holds macros, embedded objects or a link to a template or another file' };
      if (r.external && !/\/hyperlink$/i.test(r.type)) return { type: null, why: 'it reaches out to another address when opened' };
    }
  }
  // a DDE field runs a command when the document is opened and its fields updated
  // (every part of a Word file that could be XML, in any folder and by any name: Word finds a part through its
  // relationship and content type, not its name. A part whose first bytes cannot start XML, a picture or a font, is not
  // read; anything else is read whole)
  if (type === 'docx' && new Set(entries.map((x) => x.name.toLowerCase())).size !== entries.length) return { type: null, why: 'two of its parts have one name' };
  if (type === 'docx' && new Set(entries.map((x) => x.local)).size !== entries.length) return { type: null, why: 'two of its parts share their bytes' };
  const wordParts = entries.filter((x) => {
    if (type !== 'docx') return /^word\/[^/]+\.xml$/i.test(x.name);
    if (x.name.endsWith('/') || /\.rels$/i.test(x.name) || x.name === '[Content_Types].xml') return false;
    return /\.xml$/i.test(x.name) || mayBeXml(buf, x, budget);
  });
  if (budget.peek < 0) return { type: null, why: 'it has more parts than Markstage reads to check a file' };
  for (const e of wordParts) {
    if (e.usize > budget.words) return { type: null, why: 'its text is more than Markstage reads to check a file' };
    const data = bytesOf(buf, e, Math.min(16 * 1024 * 1024, budget.words));
    if (!data) return { type: null, why: 'a part of the document cannot be read' };
    budget.words -= data.length;
    const t = textOf(data);
    if (t === null) return { type: null, why: 'a part of the document cannot be read as plain XML' };
    const found = fieldRisk(t);
    if (found?.risk === 'unreadable') return { type: null, why: 'a part of the document cannot be read as plain XML' };
    if (found?.risk === 'dde') return { type: null, why: 'it holds a DDE field (a command that runs when the document is opened)' };
    if (found?.risk === 'fetch') return { type: null, why: `it holds an ${found.name} field (it fetches from another address when the document is opened)` };
    if (found?.risk === 'nested') return { type: null, why: 'it has a field inside another field’s instruction, which Markstage cannot read whole' };
  }
  return { type };
}
