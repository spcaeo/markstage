// One form with several shapes (forms.<id>.variantBy and variants): a footer form, a quote popup and an exit popup share
// one form id, so one Inbox stream and one set of limits, and each is checked on the server for what it actually asks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { makeFixture, startServer } from './helpers.mjs';
import { formsOf } from '../src/forms/config.mjs';
import { SITE, sitePost } from './forms-support.mjs';

const fail = (m) => {
  throw new Error(m);
};
const base = (over = {}) => ({
  fields: { form_type: { label: 'Form' }, name: { required: true }, email: { type: 'email', required: true }, phone: { type: 'tel' }, comment: { type: 'textarea', min: 5 } },
  variantBy: 'form_type',
  variants: { footer: { required: ['name', 'email'] }, quote: { required: ['name', 'email', 'phone'], min: { comment: 14 } } },
  ...over,
});

describe('config', () => {
  test('variantBy names a text field; each variant lists the fields it requires and the lengths it asks', () => {
    const f = formsOf({ c: base() }, fail).c;
    assert.equal(f.variantBy, 'form_type');
    assert.deepEqual(f.variants.quote, { required: ['name', 'email', 'phone'], min: { comment: 14 } });
    assert.deepEqual(f.variants.footer, { required: ['name', 'email'], min: {} });
    assert.equal(formsOf({ c: { fields: { name: {} } } }, fail).c.variants, null);
  });

  test('refused in words: variants with no variantBy, a field that is not there or is a file, a bad name, a bad shape, too many', () => {
    assert.throws(() => formsOf({ c: base({ variantBy: undefined }) }, fail), /variants needs variantBy/);
    assert.throws(() => formsOf({ c: base({ variantBy: 'nope' }) }, fail), /variantBy: "nope" is not one of its text fields/);
    assert.throws(() => formsOf({ c: { ...base(), fields: { ...base().fields, form_type: { type: 'file' } } } }, fail), /variantBy/);
    assert.throws(() => formsOf({ c: base({ variants: { 'Bad Name': {} } }) }, fail), /variant name/);
    assert.throws(() => formsOf({ c: base({ variants: { a: { required: ['ghost'] } } }) }, fail), /variants\.a\.required: "ghost" is not one of its fields/);
    assert.throws(() => formsOf({ c: base({ variants: { a: { min: { comment: 99999 } } } }) }, fail), /variants\.a\.min\.comment/);
    assert.throws(() => formsOf({ c: base({ variants: { a: { min: { name: 'x' } } } }) }, fail), /variants\.a\.min\.name/);
    assert.throws(() => formsOf({ c: base({ variants: { a: { colour: 'red' } } }) }, fail), /variants\.a\.colour: unknown/);
    assert.throws(() => formsOf({ c: base({ variants: {} }) }, fail), /at least one variant/);
    assert.throws(() => formsOf({ c: base({ variants: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`v${i}`, {}])) }) }, fail), /at most 20/);
    assert.throws(() => formsOf({ c: { fields: { name: {} }, variantBy: 'name' } }, fail), /variantBy needs variants/);
  });
});

describe('on the server', () => {
  let fx, srv, clock;
  let n = 0;
  const CONFIG = `export default {
  siteName: 'Example Co', siteUrl: 'https://${SITE}',
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],
  forms: {
    lead: {
      label: 'Lead',
      fields: { form_type: { label: 'Form' }, name: { required: true, max: 100 }, email: { type: 'email', required: true }, phone: { label: 'Phone', type: 'tel' }, budget: { label: 'Budget', max: 50 }, comment: { label: 'Comment', type: 'textarea', min: 5 } },
      variantBy: 'form_type',
      variants: {
        footer: { required: ['name', 'email'] },
        quote: { required: ['name', 'email', 'phone', 'budget'], min: { comment: 14 } },
        exit: { required: ['name', 'email', 'comment'], min: { comment: 14 } },
        lax: { required: ['name', 'email'], min: { comment: 1 } },
      },
      service: 'form_type', perDay: 500, message: 'Stored',
    },
    plain: { label: 'Plain', fields: { name: { required: true }, email: { type: 'email', required: true } }, perDay: 500, message: 'Stored' },
  },
};
`;
  const post = (body, form = 'lead') => sitePost(srv.port, `/markstage/forms/${form}`, { name: 'Jane', email: `jane${++n}@client.example`, ...body }, { headers: { 'X-Forwarded-For': `203.0.113.${(n % 250) + 1}` } });
  const rows = () => srv.app.db.prepare('SELECT * FROM form_messages ORDER BY rowid').all();
  before(async () => {
    clock = { now: Date.parse('2026-12-07T10:00:00Z') };
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A form with variants');
    srv = await startServer(fx, { clock, overrides: { collections: [], siteHosts: [SITE], trustProxy: true } });
  });
  after(() => srv.close());

  test('each shape is checked for what it asks: the footer takes a name and an email, the quote also a phone, a budget and a real message', async () => {
    assert.equal((await post({ form_type: 'footer' })).status, 200);
    const noPhone = await post({ form_type: 'quote', comment: 'We need a quote for forty projects.' });
    assert.equal(noPhone.status, 400);
    assert.deepEqual(Object.keys(noPhone.json.fields).sort(), ['budget', 'phone']);
    assert.equal(noPhone.json.fields.phone, 'Phone is required.');
    const short = await post({ form_type: 'quote', phone: '+1 416 555 0100', budget: '5k', comment: 'Too short' });
    assert.equal(short.status, 400);
    assert.match(short.json.fields.comment, /too short \(at least 14 characters\)/);
    assert.equal((await post({ form_type: 'quote', phone: '+1 416 555 0100', budget: '5k', comment: 'We need a quote for forty projects.' })).status, 200);
    // the exit popup: a message is required, and long enough, but no phone
    assert.equal((await post({ form_type: 'exit' })).status, 400);
    assert.equal((await post({ form_type: 'exit', comment: 'Leaving, but one question first.' })).status, 200);
  });

  test('one Inbox stream: all land in the one form, each with its shape in the field, filterable by it', async () => {
    const all = rows();
    assert.deepEqual([...new Set(all.map((r) => r.form))], ['lead']);
    assert.deepEqual(all.slice(0, 3).map((r) => r.service), ['footer', 'quote', 'exit']);
  });

  test('a variant\'s min replaces the field\'s own min for that shape, lower or higher; a shape that gives none keeps the field\'s', async () => {
    // the comment field asks 5 characters; "lax" asks 1, "quote" asks 14, "footer" says nothing and keeps 5
    assert.equal((await post({ form_type: 'lax', comment: 'hi' })).status, 200, 'lower than the field\'s own');
    const footer = await post({ form_type: 'footer', comment: 'hi' });
    assert.equal(footer.status, 400);
    assert.match(footer.json.fields.comment, /too short \(at least 5 characters\)/);
    assert.equal((await post({ form_type: 'footer', comment: 'hello' })).status, 200);
    const quote = await post({ form_type: 'quote', phone: '+1 416 555 0100', budget: '5k', comment: 'twelve chars' });
    assert.match(quote.json.fields.comment, /at least 14 characters/, 'higher than the field\'s own');
  });

  test('no shape, or one the form does not have, is refused naming the choices (a bot cannot pick a shape that does not exist)', async () => {
    const before = rows().length;
    for (const body of [{}, { form_type: '' }, { form_type: 'popup' }, { form_type: 'FOOTER' }, { form_type: 'footer ' + 'x'.repeat(300) }]) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
      assert.match(r.json.fields.form_type, /Form: choose one of footer, quote, exit, lax\./);
    }
    assert.equal(rows().length, before);
  });

  test('a form without variants is as before', async () => {
    assert.equal((await post({}, 'plain')).status, 200);
  });
});
