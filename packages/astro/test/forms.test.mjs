// @markstage/astro/forms, the parts that are plain functions (the browser parts are in packages/server/e2e/forms-script.e2e.mjs,
// in a real browser against a real server): where the visitor is and came from, what the server's answer means, and what the
// script can check before anything is sent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAMES, answerOf, initForms, problemOf, visitContext } from '../src/forms.mjs';

const store = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), map: m };
};

test('the visit: the page, the UTM tags, where the visitor came from; the site\'s own page is not "where they came from"', () => {
  const s = store();
  const a = visitContext({ href: 'https://www.example.com/pricing/?utm_source=news&utm_medium=email&utm_campaign=spring', referrer: 'https://www.google.com/search?q=x', store: s });
  assert.deepEqual(a, { page: 'https://www.example.com/pricing/?utm_source=news&utm_medium=email&utm_campaign=spring', referrer: 'https://www.google.com/search', landing: 'https://www.example.com/pricing/?utm_source=news&utm_medium=email&utm_campaign=spring', referringDomain: 'google.com', utmSource: 'news', utmMedium: 'email', utmCampaign: 'spring' });
  // the second page of the visit: the landing page and the referrer are still the first ones
  const b = visitContext({ href: 'https://www.example.com/contact/', referrer: 'https://www.example.com/pricing/', store: s });
  assert.deepEqual([b.page, b.landing, b.referrer, b.referringDomain, b.utmSource], ['https://www.example.com/contact/', a.landing, 'https://www.google.com/search', 'google.com', '']);
});

test('threat: only utm_* parameters of an address are passed on: a token, an email address or a #part in the page, the landing page or the referrer is dropped', () => {
  const s = store();
  const c = visitContext({ href: 'https://www.example.com/reset/?token=SECRET&email=a%40b.example&utm_source=news&x=1#access_token=T', referrer: 'https://mail.example/inbox?id=99&utm_campaign=c&session=S#frag', store: s });
  assert.deepEqual([c.page, c.landing, c.referrer], ['https://www.example.com/reset/?utm_source=news', 'https://www.example.com/reset/?utm_source=news', 'https://mail.example/inbox?utm_campaign=c']);
  for (const v of s.map.values()) assert.ok(!/SECRET|a%40b|access_token|session|id=99/.test(v), `kept in the store: ${v}`);
  const d = visitContext({ href: 'https://www.example.com/x?a=1&utm_source=a&utm_source=b&UTM_x=1&utm_=2', referrer: '', store: store() });
  assert.equal(d.page, 'https://www.example.com/x?utm_source=a&utm_source=b');
  assert.equal(visitContext({ href: 'https://www.example.com/', referrer: 'https://user:pass@mail.example/?utm_source=a', store: store() }).referrer, 'https://user:pass@mail.example/?utm_source=a'.replace('user:pass@', ''));
});

test('a visit that began on the site itself, or with no referrer, has none; a made-up referrer or no storage is not a crash', () => {
  const direct = visitContext({ href: 'https://www.example.com/', referrer: '', store: store() });
  assert.deepEqual([direct.referrer, direct.referringDomain, direct.landing], ['', '', 'https://www.example.com/']);
  const own = visitContext({ href: 'https://www.example.com/a/', referrer: 'https://www.example.com/b/', store: store() });
  assert.equal(own.referrer, '');
  const odd = visitContext({ href: 'https://www.example.com/', referrer: 'not a url', store: null });
  assert.deepEqual([odd.referrer, odd.referringDomain], ['', '']);
  const broken = { getItem() { throw new Error('private mode'); }, setItem() { throw new Error('private mode'); } };
  assert.equal(visitContext({ href: 'https://www.example.com/x', referrer: 'https://news.example/', store: broken }).referringDomain, 'news.example');
});

test('the server\'s answer: stored, a field\'s problem, a limit or a check in words, or nothing usable', () => {
  assert.deepEqual(answerOf(200, { status: 200, message: 'Thank you.' }), { ok: true, message: 'Thank you.', fields: {} });
  assert.deepEqual(answerOf(400, { status: 400, error: 'Email is not an email address.', fields: { email: 'Email is not an email address.', x: 5 } }), { ok: false, message: 'Email is not an email address.', fields: { email: 'Email is not an email address.' } });
  assert.deepEqual(answerOf(429, { status: 429, error: "You've already submitted a request today." }), { ok: false, message: "You've already submitted a request today.", fields: {} });
  assert.deepEqual(answerOf(400, { status: 400, error: 'Our spam check did not go through. Please reload the page and send the form again.' }).ok, false);
  // a gateway's page, nothing, or a 200 that is not the server's own answer: not a stored message
  for (const [status, json] of [[502, null], [200, null], [200, { message: 'hi' }], [500, 'x'], [200, []]]) assert.equal(answerOf(status, json).ok, false, `${status} ${JSON.stringify(json)}`);
  assert.equal(answerOf(200, { status: 200, message: 5 }).message, '');
});

test('what can be checked before sending: required, email, phone, minlength, in the site\'s own words first', () => {
  const none = (o) => problemOf({ value: '', ...o });
  assert.equal(none({}), '');
  assert.equal(none({ required: true }), 'Please fill in this field.');
  assert.equal(none({ required: true, error: 'We need your name.' }), 'We need your name.');
  assert.equal(problemOf({ value: ' a@b.co ', type: 'email', required: true }), '');
  assert.equal(problemOf({ value: 'a@b', type: 'email' }), 'Please enter an email address.');
  assert.equal(problemOf({ value: 'x', type: 'email', error: 'Check the address.' }), 'Check the address.');
  assert.equal(problemOf({ value: '+1 (416) 555-0100', type: 'tel' }), '');
  assert.equal(problemOf({ value: '12345', type: 'tel' }), 'Please enter a phone number.');
  assert.equal(problemOf({ value: 'call me maybe', type: 'tel' }), 'Please enter a phone number.');
  assert.equal(problemOf({ value: 'short', minLength: 14 }), 'This is too short.');
  assert.equal(problemOf({ value: 'long enough message', minLength: 14 }), '');
  assert.equal(problemOf({ value: '', minLength: 14 }), '', 'an empty optional field is not too short');
});

test('the default names are the ones the server\'s forms are configured with', () => {
  assert.deepEqual(NAMES, { started: 'started', page: 'pageUrl', referrer: 'referrerURL', landing: 'landingURL', referringDomain: 'referrerDomain', utmSource: 'u_source', utmMedium: 'u_medium', utmCampaign: 'u_campaign', honeypot: 'hp_website' });
});

test('threat: the checks never take long on a hostile value (an address of many dots, a phone of many separators)', () => {
  for (const [type, value] of [['email', `a@${'b.'.repeat(30_000)}@`], ['email', `${'a.'.repeat(30_000)}@b`], ['email', `a@${'.'.repeat(200_000)}`], ['tel', `+${'1 '.repeat(100_000)}x`], ['tel', ' '.repeat(500_000)], ['text', 'x'.repeat(2_000_000)]]) {
    const t0 = process.hrtime.bigint();
    problemOf({ value, type, minLength: 10 });
    assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 300, `${type} ${value.slice(0, 10)}`);
  }
});

test('initForms with no document does nothing (a build, a worker)', () => {
  assert.deepEqual(initForms({}, null), []);
});
