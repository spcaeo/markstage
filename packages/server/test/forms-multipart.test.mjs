// Reading a form post that carries files (forms/multipart.mjs). The body is untrusted: every limit is checked while
// reading, and a part that is not plainly a form field or a file is refused.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { boundaryOf, parseMultipart } from '../src/forms/multipart.mjs';

const B = 'xX-boundary-123';
const buf = (x) => (Buffer.isBuffer(x) ? x : Buffer.from(x, 'utf8'));
const part = (headers, data) => Buffer.concat([buf(`--${B}\r\n${headers.join('\r\n')}\r\n\r\n`), buf(data), buf('\r\n')]);
const body = (...parts) => Buffer.concat([...parts, buf(`--${B}--\r\n`)]);
const field = (name, value) => part([`Content-Disposition: form-data; name="${name}"`], value);
const file = (name, filename, data, type = 'application/pdf') => part([`Content-Disposition: form-data; name="${name}"; filename="${filename}"`, `Content-Type: ${type}`], data);

describe('the boundary', () => {
  test('taken from the Content-Type, quoted or not; anything not a boundary is refused', () => {
    assert.equal(boundaryOf(`multipart/form-data; boundary=${B}`), B);
    assert.equal(boundaryOf(`multipart/form-data; boundary="${B}"`), B);
    assert.equal(boundaryOf('MULTIPART/FORM-DATA; charset=utf-8; boundary=abc'), 'abc');
    for (const bad of ['multipart/form-data', 'multipart/form-data; boundary=', 'multipart/form-data; boundary=a b', `multipart/form-data; boundary=${'a'.repeat(71)}`, 'multipart/form-data; boundary="a\r\nb"', 'application/json; boundary=abc', 'multipart/mixed; boundary=abc', '']) assert.equal(boundaryOf(bad), null, bad);
  });
});

describe('parseMultipart', () => {
  test('text fields and files, in order; a file keeps its bytes exactly (binary, CRLF, a boundary-like text inside)', () => {
    const bin = Buffer.concat([Buffer.from([0, 255, 13, 10, 0x25, 0x50]), Buffer.from(`\r\n--${B.slice(0, 5)} not the boundary`, 'latin1')]);
    const parts = parseMultipart(body(field('name', 'Jane Doe'), file('brief', 'brief.pdf', bin), field('comment', 'Line 1\r\nLine 2')), B);
    assert.deepEqual(parts.map((p) => [p.name, p.filename]), [['name', null], ['brief', 'brief.pdf'], ['comment', null]]);
    assert.equal(parts[0].data.toString('utf8'), 'Jane Doe');
    assert.equal(parts[2].data.toString('utf8'), 'Line 1\r\nLine 2');
    assert.ok(parts[1].data.equals(bin));
    assert.equal(parts[1].type, 'application/pdf');
  });

  test('a file input with no file chosen is an empty file part with an empty file name', () => {
    const [p] = parseMultipart(body(file('brief', '', '', 'application/octet-stream')), B);
    assert.deepEqual([p.name, p.filename, p.data.length], ['brief', '', 0]);
  });

  test('a UTF-8 file name, an escaped quote, and a name with path parts are returned as sent (the caller cleans them)', () => {
    const parts = parseMultipart(body(file('f', 'Résumé “final”.pdf', 'x'), file('g', 'a\\"b.pdf', 'x'), file('h', '../../etc/passwd', 'x')), B);
    assert.deepEqual(parts.map((p) => p.filename), ['Résumé “final”.pdf', 'a"b.pdf', '../../etc/passwd']);
  });

  test('threat: a missing or damaged body is refused in plain words, never half read', () => {
    const cases = [
      ['no closing boundary', buf(`--${B}\r\nContent-Disposition: form-data; name="a"\r\n\r\nvalue\r\n`)],
      ['text before the first boundary', buf(`junk\r\n--${B}\r\nContent-Disposition: form-data; name="a"\r\n\r\nv\r\n--${B}--\r\n`)],
      ['no headers end', buf(`--${B}\r\nContent-Disposition: form-data; name="a"\r\nvalue\r\n--${B}--\r\n`)],
      ['empty', Buffer.alloc(0)],
      ['the wrong boundary', buf(body(field('a', 'b')).toString('utf8').replaceAll(B, 'other'))],
    ];
    for (const [why, b] of cases) assert.throws(() => parseMultipart(b, B), { status: 400 }, why);
  });

  test('threat: a part with no Content-Disposition name, or not form-data, is refused', () => {
    assert.throws(() => parseMultipart(body(part(['Content-Type: text/plain'], 'x')), B), { status: 400 });
    assert.throws(() => parseMultipart(body(part(['Content-Disposition: attachment; name="a"'], 'x')), B), { status: 400 });
    assert.throws(() => parseMultipart(body(part(['Content-Disposition: form-data'], 'x')), B), { status: 400 });
  });

  test('threat: an encoded part (Content-Transfer-Encoding other than binary) is refused: what is stored is what was sent', () => {
    assert.throws(() => parseMultipart(body(part(['Content-Disposition: form-data; name="a"; filename="a.pdf"', 'Content-Transfer-Encoding: base64'], 'AAAA')), B), { status: 400 });
    assert.equal(parseMultipart(body(part(['Content-Disposition: form-data; name="a"', 'Content-Transfer-Encoding: binary'], 'x')), B).length, 1);
  });

  test('threat: too many parts, an over-long header block or name are refused', () => {
    const many = body(...Array.from({ length: 41 }, (_, i) => field(`f${i}`, 'x')));
    assert.throws(() => parseMultipart(many, B), { status: 400 });
    assert.equal(parseMultipart(many, B, { maxParts: 50 }).length, 41);
    assert.throws(() => parseMultipart(body(part(['Content-Disposition: form-data; name="a"', `X-Pad: ${'a'.repeat(5000)}`], 'x')), B), { status: 400 });
    assert.throws(() => parseMultipart(body(field('n'.repeat(101), 'x')), B), { status: 400 });
  });
});
