// Reading a form post that carries files: multipart/form-data (RFC 7578), from a body already held in memory (the route
// reads it with a size limit first, forms/submit.mjs). The body is untrusted, so the reader is strict:
//   the first bytes are the first boundary (no preamble); each part has a Content-Disposition `form-data` with a name;
//   at most `maxParts` parts, header blocks under `maxHeaderBytes`, names under 100 characters;
//   a part encoded with Content-Transfer-Encoding other than 7bit, 8bit or binary is refused, so what is stored is
//   exactly what was sent. Nothing is ever written or run here.
// A part's file name and Content-Type are the sender's words: the caller never trusts them (forms/files.mjs).
import { HttpError } from '../util.mjs';

const BAD = 'The form could not be read.';
const bad = (why) => new HttpError(400, 'bad-request', `${BAD} (${why})`);
// RFC 2046: 1 to 70 characters of a limited set, not ending in a space; here also no space at all
const BOUNDARY = /^[0-9A-Za-z'()+_,./:=?-]{1,70}$/;

/** The boundary of a multipart/form-data Content-Type, or null when it is not one (or the boundary is not valid). */
export function boundaryOf(contentType) {
  const m = /^\s*multipart\/form-data\s*;(.*)$/is.exec(String(contentType ?? ''));
  if (!m) return null;
  const p = /(?:^|;)\s*boundary\s*=\s*(?:"([^"]*)"|([^\s;]*))\s*(?:;|$)/i.exec(`;${m[1]}`);
  const b = p ? (p[1] ?? p[2]) : null;
  return b && BOUNDARY.test(b) ? b : null;
}

/** A header parameter (name or filename) from a Content-Disposition value, with \" and \\ undone; null when absent. */
function param(value, key) {
  const m = new RegExp(`;\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^\\s;"]*))`, 'i').exec(value);
  if (!m) return null;
  return m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2];
}

/**
 * The parts of a body: [{name, filename (null for a text field), type (null when none), data: Buffer}]. Throws a 400
 * HttpError for anything damaged or not allowed.
 */
export function parseMultipart(buf, boundary, { maxParts = 40, maxHeaderBytes = 2048 } = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad('empty');
  const delim = Buffer.from(`--${boundary}`, 'latin1');
  if (buf.indexOf(delim) !== 0) throw bad('it does not start with its boundary');
  const next = Buffer.from(`\r\n--${boundary}`, 'latin1');
  const out = [];
  let pos = delim.length;
  for (;;) {
    // after a boundary: "--" ends the body, CRLF starts a part
    if (buf.subarray(pos, pos + 2).toString('latin1') === '--') return out;
    if (buf.subarray(pos, pos + 2).toString('latin1') !== '\r\n') throw bad('a boundary is followed by something else');
    pos += 2;
    if (out.length >= maxParts) throw bad(`more than ${maxParts} parts`);
    const headEnd = buf.indexOf('\r\n\r\n', pos);
    if (headEnd < 0 || headEnd - pos > maxHeaderBytes) throw bad('a part has no end of headers, or too long ones');
    const headers = new Map();
    for (const line of buf.subarray(pos, headEnd).toString('utf8').split('\r\n')) {
      const i = line.indexOf(':');
      if (i < 1) throw bad('a header line is not "name: value"');
      headers.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
    }
    const start = headEnd + 4;
    const end = buf.indexOf(next, start);
    if (end < 0) throw bad('it is cut short');
    const dispo = headers.get('content-disposition') ?? '';
    if (!/^form-data\s*(;|$)/i.test(dispo)) throw bad('a part is not form-data');
    const name = param(dispo, 'name');
    if (!name || name.length > 100) throw bad('a part has no name, or a long one');
    const encoding = (headers.get('content-transfer-encoding') ?? 'binary').toLowerCase();
    if (!['binary', '7bit', '8bit'].includes(encoding)) throw bad('a part is encoded');
    out.push({ name, filename: param(dispo, 'filename'), type: headers.get('content-type') ?? null, data: buf.subarray(start, end) });
    pos = end + 2 + delim.length;
  }
}
