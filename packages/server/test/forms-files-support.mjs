// What the file-upload tests send: small real files of each accepted kind, and a multipart post to the site host.
import http from 'node:http';
import zlib from 'node:zlib';
import { makePng } from './helpers.mjs';
import { SITE } from './forms-support.mjs';

/** A zip with these files (deflated), as an Office file is. */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const crc = zlib.crc32(data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    locals.push(head, n, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    centrals.push(c, n);
    offset += head.length + n.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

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
