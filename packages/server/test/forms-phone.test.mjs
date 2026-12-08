// A phone number with a country (forms/phone.mjs): `type: 'tel'` with `format: 'e164'` and an optional `countryField`.
// The server checks the international format (a + and the country calling code, 7 to 15 digits), keeps the number in one
// shape (+14165550100) and keeps the country beside it, checking that the country the visitor's picker named fits the
// number's calling code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { as, makeFixture, startServer } from './helpers.mjs';
import { formsOf } from '../src/forms/config.mjs';
import { CALLING_CODES, countriesOfCode, parsePhone, phoneOf } from '../src/forms/phone.mjs';
import { SITE, sitePost } from './forms-support.mjs';

const fail = (m) => {
  throw new Error(m);
};

describe('the number: international format, one shape', () => {
  test('a + and a country code, in the ways people write it, becomes +<digits> with the code found', () => {
    const ok = {
      '+1 416 555 0100': ['+14165550100', '1'],
      '+1 (416) 555-0100': ['+14165550100', '1'],
      '+1.416.555.0100': ['+14165550100', '1'],
      '001 416 555 0100': ['+14165550100', '1'],
      '+44 20 7946 0958': ['+442079460958', '44'],
      '+44 (0) 20 7946 0958': ['+442079460958', '44'],
      '+91 98765 43210': ['+919876543210', '91'],
      '+353 1 234 5678': ['+35312345678', '353'],
      '+971 4 123 4567': ['+97141234567', '971'],
      '+7 495 123-45-67': ['+74951234567', '7'],
      '+86 138 1234 5678': ['+8613812345678', '86'],
      '  +61 2 9876 5432  ': ['+61298765432', '61'],
    };
    for (const [input, [e164, code]] of Object.entries(ok)) {
      const r = parsePhone(input);
      assert.deepEqual([r.e164, r.code], [e164, code], input);
    }
  });

  test('no +, a code that does not exist, too short, too long, letters, a leading 0: refused, each with its reason', () => {
    const bad = {
      '416 555 0100': 'plus',
      '(416) 555-0100': 'plus',
      '+0 416 555 0100': 'code',
      '+999 123 4567': 'code',
      '+800 1234 5678': 'code',
      '+210 1234567': 'code',
      '+1 416': 'length',
      '+44 20 7946 0958 1234 5678': 'length',
      '+1 416 555 CALL': 'format',
      '+1 416 555 0100 ext 5': 'format',
      '+': 'format',
      '++44 20 7946 0958': 'format',
      '+44-20-7946-0958x': 'format',
      '': 'format',
    };
    for (const [input, why] of Object.entries(bad)) assert.equal(parsePhone(input).error, why, JSON.stringify(input));
  });

  test('a North American number that cannot exist (bots make them up) is refused as before; other codes are not judged by it', () => {
    assert.equal(parsePhone('+1 (890) 755-9294').error, 'format');
    assert.equal(parsePhone('+1 416 111 0100').error, 'format');
    assert.equal(parsePhone('+1 416 555 0100').e164, '+14165550100');
    assert.equal(parsePhone('+91 890 755 9294').e164, '+918907559294');
  });

  test('the table: calling codes are prefix-free (so the code is never guessed wrong), and every country has a two-letter code', () => {
    const codes = Object.keys(CALLING_CODES);
    for (const a of codes) for (const b of codes) if (a !== b) assert.ok(!b.startsWith(a), `${a} is a prefix of ${b}`);
    for (const [code, list] of Object.entries(CALLING_CODES)) for (const c of list) assert.match(c, /^[A-Z]{2}$/, `${code} ${c}`);
    assert.deepEqual(countriesOfCode('91'), ['IN']);
    assert.ok(countriesOfCode('1').includes('CA') && countriesOfCode('1').includes('US'));
    assert.deepEqual(countriesOfCode('999'), []);
  });
});

describe('the country the visitor chose', () => {
  const f = { key: 'phone', label: 'Phone', type: 'tel', format: 'e164', countryField: 'country_code', required: false, min: 0, max: 200 };
  test('it must fit the number: +1 for Canada or the US, +44 for the United Kingdom or Guernsey; any other is a mismatch', () => {
    assert.deepEqual(phoneOf(f, '+1 416 555 0100', 'CA'), { value: '+14165550100', country: 'CA' });
    assert.deepEqual(phoneOf(f, '+1 212 555 0100', 'us'), { value: '+12125550100', country: 'US' }, 'case does not matter');
    assert.deepEqual(phoneOf(f, '+44 20 7946 0958', 'GG'), { value: '+442079460958', country: 'GG' });
    assert.match(phoneOf(f, '+44 20 7946 0958', 'FR').countryError, /does not fit/);
    assert.match(phoneOf(f, '+1 416 555 0100', 'GB').countryError, /does not fit/);
    for (const junk of ['XX', 'CAN', 'C', '1', 'C A', '<script>']) assert.match(phoneOf(f, '+1 416 555 0100', junk).countryError, /not a country code/, junk);
  });

  test('with none posted, it is read from the number when one country has that code; left empty when several share it', () => {
    assert.equal(phoneOf(f, '+91 98765 43210', '').country, 'IN');
    assert.equal(phoneOf(f, '+91 98765 43210', undefined).country, 'IN');
    assert.equal(phoneOf(f, '+1 416 555 0100', '').country, '', 'North America shares +1: not guessed');
    assert.equal(phoneOf(f, '+44 20 7946 0958', '').country, '');
  });

  test('no number sent: nothing to check (an optional field), and a required one says so', () => {
    assert.deepEqual(phoneOf(f, '', 'CA'), { value: '', country: '' });
    assert.match(phoneOf({ ...f, required: true }, '', 'CA').error, /Phone is required/);
    assert.match(phoneOf(f, '+999 1', 'CA').error, /not a phone number with a country code/);
    // no countryField: the number only
    assert.deepEqual(phoneOf({ ...f, countryField: null }, '+91 98765 43210', 'IN'), { value: '+919876543210', country: '' });
  });
});

describe('config', () => {
  const form = (phone, extra = {}) => ({ c: { fields: { name: {}, email: { type: 'email' }, phone, country_code: { label: 'Country', max: 2 }, ...extra } } });
  test('format e164 and a countryField that is another text field', () => {
    const f = formsOf(form({ type: 'tel', format: 'e164', countryField: 'country_code' }), fail).c.fields.find((x) => x.key === 'phone');
    assert.deepEqual([f.format, f.countryField], ['e164', 'country_code']);
    assert.equal(formsOf(form({ type: 'tel' }), fail).c.fields.find((x) => x.key === 'phone').format, null);
    assert.equal(formsOf(form({ type: 'tel', format: 'e164' }), fail).c.fields.find((x) => x.key === 'phone').countryField, null);
  });
  test('refused in words: another format, a format on another type, a countryField with no format or one that is not a field, itself or a file', () => {
    assert.throws(() => formsOf(form({ type: 'tel', format: 'national' }), fail), /format must be 'e164'/);
    assert.throws(() => formsOf(form({ type: 'text', format: 'e164' }), fail), /format is only for a field of type 'tel'/);
    assert.throws(() => formsOf(form({ type: 'tel', countryField: 'country_code' }), fail), /countryField needs format: 'e164'/);
    assert.throws(() => formsOf(form({ type: 'tel', format: 'e164', countryField: 'nope' }), fail), /countryField: "nope" is not one of its text fields/);
    assert.throws(() => formsOf(form({ type: 'tel', format: 'e164', countryField: 'phone' }), fail), /countryField/);
    assert.throws(() => formsOf(form({ type: 'tel', format: 'e164', countryField: 'doc' }, { doc: { type: 'file' } }), fail), /countryField/);
    assert.throws(() => formsOf({ c: { fields: { name: {}, a: { type: 'tel', format: 'e164', countryField: 'country_code' }, b: { type: 'tel', format: 'e164', countryField: 'country_code' }, country_code: {} } } }, fail), /already the country of/);
  });
});

describe('on the server', () => {
  let fx, srv, clock, admin;
  let n = 0;
  const CONFIG = `export default {
  siteName: 'Example Co', siteUrl: 'https://${SITE}',
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],
  forms: {
    contact: { label: 'Contact', fields: { name: { required: true }, email: { type: 'email', required: true }, phone: { label: 'Phone', type: 'tel', format: 'e164', countryField: 'country_code', required: true }, country_code: { label: 'Country', max: 2 }, old: { label: 'Old style', type: 'tel' } }, perDay: 500, message: 'Stored' },
  },
};
`;
  const post = (body) => sitePost(srv.port, '/markstage/forms/contact', { name: 'Jane', email: `jane${++n}@client.example`, ...body }, { headers: { 'X-Forwarded-For': `203.0.113.${(n % 250) + 1}` } });
  const last = () => srv.app.db.prepare('SELECT * FROM form_messages ORDER BY rowid DESC LIMIT 1').get();
  before(async () => {
    clock = { now: Date.parse('2026-12-07T10:00:00Z') };
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A form with phone numbers');
    srv = await startServer(fx, { clock, overrides: { collections: [], siteHosts: [SITE], trustProxy: true } });
    admin = await as(srv, 'administrator');
  });
  after(() => srv.close());

  test('a number with its country: kept in one shape with the country, and the Inbox shows both', async () => {
    const r = await post({ phone: '+1 (416) 555-0100', country_code: 'ca' });
    assert.equal(r.status, 200, r.text);
    const f = JSON.parse(last().fields);
    assert.deepEqual([f.phone, f.country_code], ['+14165550100', 'CA']);
    const detail = (await admin.get(`/inbox/${last().id}`)).json;
    assert.deepEqual(detail.fields.filter((x) => ['phone', 'country_code'].includes(x.key)).map((x) => x.value), ['+14165550100', 'CA']);
  });

  test('no country posted: read from the number when only one country has that code', async () => {
    assert.equal((await post({ phone: '+91 98765 43210' })).status, 200);
    assert.deepEqual([JSON.parse(last().fields).phone, JSON.parse(last().fields).country_code], ['+919876543210', 'IN']);
  });

  test('refused with the field named, nothing stored: no +, an unknown code, a country that does not fit, junk as the country', async () => {
    const before = srv.app.db.prepare('SELECT COUNT(*) AS n FROM form_messages').get().n;
    for (const [body, key, re] of [
      [{ phone: '416 555 0100', country_code: 'CA' }, 'phone', /not a phone number with a country code/],
      [{ phone: '+999 123 4567', country_code: '' }, 'phone', /not a phone number with a country code/],
      [{ phone: '+44 20 7946 0958', country_code: 'FR' }, 'country_code', /does not fit/],
      [{ phone: '+1 416 555 0100', country_code: '<b>' }, 'country_code', /not a country code/],
      [{ phone: '', country_code: 'CA' }, 'phone', /Phone is required/],
    ]) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.json.fields[key], re, JSON.stringify(body));
    }
    assert.equal(srv.app.db.prepare('SELECT COUNT(*) AS n FROM form_messages').get().n, before);
  });

  test('a tel field with no format keeps its old rule (7 to 15 digits, any way of writing it)', async () => {
    assert.equal((await post({ phone: '+1 416 555 0100', country_code: 'CA', old: '416 555 0100' })).status, 200);
    assert.equal(JSON.parse(last().fields).old, '416 555 0100');
  });
});
