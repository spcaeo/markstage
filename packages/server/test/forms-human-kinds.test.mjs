// reCAPTCHA v3 and hCaptcha as human checks (forms/human.mjs), next to Turnstile. The vendors are never called: a fake
// answers their addresses. Each test below is one item of the threat list in docs/API-INBOX.md "The human check".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { as, makeFixture, startServer } from './helpers.mjs';
import { formsOf } from '../src/forms/config.mjs';
import { checkHuman, humanSettingsOf } from '../src/forms/human.mjs';
import { CONTACT_CONFIG, SITE, sitePost } from './forms-support.mjs';

const SECRET = 'sekrit-value-that-must-never-leak-0123456789';
const RECAPTCHA_URL = 'https://www.google.com/recaptcha/api/siteverify';
const HCAPTCHA_URL = 'https://api.hcaptcha.com/siteverify';
const RC_KEY = '6LcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const HC_KEY = '10000000-ffff-ffff-ffff-000000000001';

function fakeVendor(answer) {
  const calls = [];
  const impl = async (url, init) => {
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    calls.push({ url: String(url), body, init });
    const a = await answer(body);
    if (a instanceof Error) throw a;
    return new Response(a.raw ?? JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, impl };
}
const fail = (m) => {
  throw new Error(m);
};
const form = (human) => ({ c: { fields: { name: {}, email: { type: 'email' } }, human } });

describe('reCAPTCHA v3', () => {
  const human = { kind: 'recaptcha-v3', siteKey: RC_KEY, env: 'RC', field: 'g-recaptcha-response', action: 'contact', minScore: 0.5 };
  const env = { RC_SECRET: SECRET };
  const opts = (impl, more = {}) => ({ env, fetchImpl: impl, hosts: [SITE], ip: '203.0.113.7', ...more });
  const good = { success: true, score: 0.9, action: 'contact', hostname: SITE };

  test('a good pass: human; Google gets the secret, the pass and the visitor address, at its own address only', async () => {
    const v = fakeVendor(() => ({ json: good }));
    assert.deepEqual(await checkHuman(human, 'pass-1', opts(v.impl)), { verdict: 'human' });
    assert.equal(v.calls.length, 1);
    assert.equal(v.calls[0].url, RECAPTCHA_URL);
    assert.deepEqual(v.calls[0].body, { secret: SECRET, response: 'pass-1', remoteip: '203.0.113.7' });
    // threat: a redirect must never carry the secret somewhere else
    assert.equal(v.calls[0].init.redirect, 'error');
    assert.equal(v.calls[0].init.method, 'POST');
  });

  test('threat: a low score is a bot; the line is minScore (0.5 unless set), and the score is in the words, the secret is not', async () => {
    const v = fakeVendor((b) => ({ json: { ...good, score: Number(b.response.split('-')[1]) } }));
    assert.equal((await checkHuman(human, 'p-0.9', opts(v.impl))).verdict, 'human');
    assert.equal((await checkHuman(human, 'p-0.5', opts(v.impl))).verdict, 'human', 'exactly the line passes');
    const low = await checkHuman(human, 'p-0.3', opts(v.impl));
    assert.equal(low.verdict, 'bot');
    assert.match(low.why, /scored this visit 0\.3, under the 0\.5/);
    assert.ok(!low.why.includes(SECRET));
    assert.equal((await checkHuman({ ...human, minScore: 0.2 }, 'p-0.3', opts(v.impl))).verdict, 'human');
    assert.equal((await checkHuman({ ...human, minScore: 0.95 }, 'p-0.9', opts(v.impl))).verdict, 'bot');
  });

  test('threat: no pass, a forged or reused one, an over-long one, a pass for another site or action: a bot', async () => {
    const v = fakeVendor((b) => {
      if (b.response === 'other-site') return { json: { ...good, hostname: 'evil.example' } };
      if (b.response === 'other-action') return { json: { ...good, action: 'newsletter' } };
      if (b.response === 'old') return { json: { success: false, 'error-codes': ['timeout-or-duplicate'] } };
      return { json: { success: false, 'error-codes': ['invalid-input-response'] } };
    });
    assert.equal((await checkHuman(human, '', opts(v.impl))).verdict, 'bot');
    assert.equal((await checkHuman(human, 'x'.repeat(4097), opts(v.impl))).verdict, 'bot');
    assert.equal(v.calls.length, 0, 'no pass, or one too long: Google is not asked');
    for (const p of ['forged', 'old', 'other-site', 'other-action']) assert.equal((await checkHuman(human, p, opts(v.impl))).verdict, 'bot', p);
    // no action named by the form: a pass for any action is taken
    assert.equal((await checkHuman({ ...human, action: null }, 'other-action', opts(v.impl))).verdict, 'human');
  });

  test("threat: a reply with no score (a v2 key by mistake) is the site's set-up slip, not the visitor: let through, and said", async () => {
    const v = fakeVendor(() => ({ json: { success: true, hostname: SITE, action: 'contact' } }));
    const r = await checkHuman(human, 'p', opts(v.impl));
    assert.equal(r.verdict, 'unchecked');
    assert.match(r.why, /no score/);
  });

  test('threat: Google down, garbage, a huge reply, our own wrong secret, or no secret: let through, never lost, no secret in the words', async () => {
    const cases = [
      fakeVendor(() => new Error('connect ETIMEDOUT')),
      fakeVendor(() => ({ status: 503, raw: '<html>busy</html>' })),
      fakeVendor(() => ({ status: 500, json: {} })),
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['invalid-input-secret'] } })),
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['missing-input-secret'] } })),
    ];
    for (const v of cases) {
      const r = await checkHuman(human, 'pass', opts(v.impl));
      assert.equal(r.verdict, 'unchecked');
      assert.ok(!r.why.includes(SECRET));
    }
    const none = await checkHuman(human, '', opts(cases[0].impl, { env: {} }));
    assert.deepEqual(none, { verdict: 'unchecked', why: 'RC_SECRET is not set on this server, so the human check did not run.' });
    assert.equal(humanSettingsOf(human, {}).on, false);
  });

  test('threat: the check fails shut: a code that is not ours, a reply that is not JSON, a huge one, a 4xx with no code, a 200 with no host, and an unlisted reply are all a bot', async () => {
    const shut = [
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['bad-request'] } })),
      // codes a visitor can cause with a pass made for another site key, or the vendor's own fault: a bot, never a let-through
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['sitekey-secret-mismatch'] } })),
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['not-using-dummy-passcode'] } })),
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['internal-error'] } })),
      fakeVendor(() => ({ json: { success: false, 'error-codes': ['some-new-code-the-vendor-added'] } })),
      fakeVendor(() => ({ raw: '<html>a captive portal</html>' })),
      fakeVendor(() => ({ raw: 'x'.repeat(200_000) })),
      fakeVendor(() => ({ status: 400, json: {} })),
      fakeVendor(() => ({ status: 403, raw: 'denied' })),
      fakeVendor(() => ({ status: 429, json: {} })),
      fakeVendor(() => ({ json: { success: true, score: 0.9, action: 'contact' } })),
      fakeVendor(() => ({ json: { success: true, score: 0.9, action: 'contact', hostname: '' } })),
      fakeVendor(() => ({ json: { success: false } })),
      fakeVendor(() => ({ json: [] })),
    ];
    for (const [i, v] of shut.entries()) {
      const r = await checkHuman(human, 'pass', opts(v.impl));
      assert.equal(r.verdict, 'bot', `case ${i}: ${r.why}`);
      assert.ok(!r.why.includes(SECRET));
    }
  });

  test('threat: a vendor test secret on a live server turns the check off, said in words (it would pass anyone); on a test server it works', async () => {
    const v = fakeVendor(() => ({ json: { success: true, hostname: 'dummy-key-pass', score: 0.9, action: 'contact' } }));
    const test = { RC_SECRET: '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe' }; // Google's published v2 test secret (public) // gitleaks:allow
    const live = await checkHuman(human, 'p', opts(v.impl, { env: test, production: true }));
    assert.equal(live.verdict, 'unchecked');
    assert.match(live.why, /a vendor test secret is set in RC_SECRET on this live server/);
    assert.equal(v.calls.length, 0, 'not even sent');
    assert.equal((await checkHuman(human, 'p', opts(v.impl, { env: test, production: false }))).verdict, 'human');
    assert.equal(humanSettingsOf(human, test, { production: true }).test, true);
    assert.equal(humanSettingsOf(human, env, { production: true }).on, true);
  });

  test('threat: a secret equal to the public site key (the wrong one pasted) is a set-up slip, said without printing it', async () => {
    const v = fakeVendor(() => ({ json: good }));
    const r = await checkHuman(human, 'p', opts(v.impl, { env: { RC_SECRET: RC_KEY } }));
    assert.equal(r.verdict, 'unchecked');
    assert.match(r.why, /site key/);
    assert.equal(v.calls.length, 0, 'the key is not sent anywhere');
    assert.ok(!r.why.includes(RC_KEY));
  });

  test('config: defaults (RECAPTCHA env, g-recaptcha-response, minScore 0.5); minScore from 0 to 1 only; nothing secret in the file', () => {
    assert.deepEqual(formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY, action: 'contact' }), fail).c.human, { kind: 'recaptcha-v3', siteKey: RC_KEY, env: 'RECAPTCHA', field: 'g-recaptcha-response', action: 'contact', minScore: 0.5 });
    assert.throws(() => formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY }), fail), /human\.action is required for 'recaptcha-v3'/);
    assert.equal(formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY, minScore: 0.7, action: 'contact/footer' }), fail).c.human.minScore, 0.7);
    assert.equal(formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY, minScore: 0, action: 'contact' }), fail).c.human.minScore, 0);
    for (const bad of [-0.1, 1.5, '0.5', NaN, null]) assert.throws(() => formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY, minScore: bad, action: 'contact' }), fail), /minScore/, String(bad));
    assert.throws(() => formsOf(form({ kind: 'recaptcha-v3', siteKey: RC_KEY, action: 'contact', secret: 'x' }), fail), /human.secret: unknown/);
    assert.throws(() => formsOf(form({ kind: 'recaptcha-v3', siteKey: 'short', action: 'contact' }), fail), /siteKey/);
    // minScore means nothing to the other checks
    assert.throws(() => formsOf(form({ kind: 'turnstile', siteKey: '1x00000000000000000000AA', minScore: 0.5 }), fail), /minScore/);
  });
});

describe('hCaptcha', () => {
  const human = { kind: 'hcaptcha', siteKey: HC_KEY, env: 'HC', field: 'h-captcha-response', action: null };
  const env = { HC_SECRET: SECRET };
  const opts = (impl, more = {}) => ({ env, fetchImpl: impl, hosts: [SITE], ip: '203.0.113.7', ...more });

  test('a good pass: human; hCaptcha also gets the site key it should have been made for', async () => {
    const v = fakeVendor(() => ({ json: { success: true, hostname: SITE } }));
    assert.deepEqual(await checkHuman(human, 'pass-1', opts(v.impl)), { verdict: 'human' });
    assert.equal(v.calls[0].url, HCAPTCHA_URL);
    assert.deepEqual(v.calls[0].body, { secret: SECRET, response: 'pass-1', remoteip: '203.0.113.7', sitekey: HC_KEY });
    assert.equal(v.calls[0].init.redirect, 'error');
  });

  test('threat: no pass, forged, reused, expired, or for another site: a bot', async () => {
    const codes = { forged: 'invalid-input-response', reused: 'already-seen-response', both: 'invalid-or-already-seen-response', late: 'expired-input-response' };
    const v = fakeVendor((b) => (b.response === 'other' ? { json: { success: true, hostname: 'evil.example' } } : { json: { success: false, 'error-codes': [codes[b.response] ?? 'invalid-input-response'] } }));
    assert.equal((await checkHuman(human, '', opts(v.impl))).verdict, 'bot');
    assert.equal(v.calls.length, 0);
    for (const p of [...Object.keys(codes), 'other']) assert.equal((await checkHuman(human, p, opts(v.impl))).verdict, 'bot', p);
  });

  test('threat: the hCaptcha test secret names no real host, so the host is not compared', async () => {
    const v = fakeVendor(() => ({ json: { success: true, hostname: 'dummy-key-pass' } }));
    const r = await checkHuman(human, '10000000-aaaa-bbbb-cccc-000000000001', opts(v.impl, { env: { HC_SECRET: `0x${'0'.repeat(40)}` } }));
    assert.equal(r.verdict, 'human');
  });

  test('threat: hCaptcha down or our secret wrong: let through, no secret in the words', async () => {
    for (const v of [fakeVendor(() => new Error('down')), fakeVendor(() => ({ json: { success: false, 'error-codes': ['invalid-input-secret'] } })), fakeVendor(() => ({ json: { success: false, 'error-codes': ['missing-input-secret'] } }))]) {
      const r = await checkHuman(human, 'pass', opts(v.impl));
      assert.equal(r.verdict, 'unchecked');
      assert.ok(!r.why.includes(SECRET));
      assert.match(r.why, /hCaptcha/);
    }
  });

  test('config: the public site key (a UUID) only; a secret (0x… or ES_…) pasted there is refused; no action', () => {
    assert.deepEqual(formsOf(form({ kind: 'hcaptcha', siteKey: HC_KEY }), fail).c.human, { kind: 'hcaptcha', siteKey: HC_KEY, env: 'HCAPTCHA', field: 'h-captcha-response', action: null });
    assert.throws(() => formsOf(form({ kind: 'hcaptcha', siteKey: `0x${'a1'.repeat(20)}` }), fail), /looks like the secret key/);
    assert.throws(() => formsOf(form({ kind: 'hcaptcha', siteKey: `ES_${'a'.repeat(32)}` }), fail), /looks like the secret key/);
    assert.throws(() => formsOf(form({ kind: 'hcaptcha', siteKey: HC_KEY, action: 'contact' }), fail), /human.action/);
    assert.throws(() => formsOf(form({ kind: 'hcaptcha', siteKey: HC_KEY, minScore: 0.5 }), fail), /minScore/);
    assert.throws(() => formsOf(form({ kind: 'hcaptcha', siteKey: HC_KEY, field: 'email' }), fail), /not a field/);
    assert.throws(() => formsOf(form({ kind: 'nope', siteKey: HC_KEY }), fail), /must be one of 'turnstile', 'recaptcha-v3', 'hcaptcha'/);
  });
});

describe('on the server: each check keeps a bot out and loses no real visitor', () => {
  const realFetch = globalThis.fetch;
  const clock = { now: Date.parse('2026-12-07T10:00:00Z') };
  const servers = [];
  let n = 0;

  async function boot(human, vendor, url) {
    const f = makeFixture({ checks: false });
    fs.writeFileSync(path.join(f.site, 'markstage.config.mjs'), CONTACT_CONFIG.replace("message: 'Data stored successfully',", `message: 'Data stored successfully', human: ${JSON.stringify(human)},`));
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'A form with a human check');
    globalThis.fetch = (u, init) => (String(u) === url ? vendor.impl(u, init) : realFetch(u, init));
    const srv = await startServer(f, { clock, overrides: { collections: [], siteHosts: [SITE], trustProxy: true } });
    servers.push(srv);
    const post = (body) => sitePost(srv.port, '/markstage/forms/contact', body, { headers: { 'X-Forwarded-For': `203.0.113.${(++n % 200) + 1}` } });
    const rows = () => srv.app.db.prepare('SELECT * FROM form_messages ORDER BY at, rowid').all();
    const events = (id) => srv.app.db.prepare('SELECT change FROM form_events WHERE message_id = ? ORDER BY id').all(id).map((e) => e.change);
    return { srv, post, rows, events };
  }
  const lead = (field, pass, over = {}) => ({ name: 'Jane Doe', email: `jane${++n}@client.example`, number: '+1 (416) 555-0100', comment: 'We need our boards moved from Asana, about 40 projects.', hp_website: '', started: String(clock.now - 20_000), [field]: pass, ...over });
  after(async () => {
    globalThis.fetch = realFetch;
    delete process.env.RC_SECRET;
    delete process.env.HC_SECRET;
    await new Promise((r) => setTimeout(r, 200));
    for (const s of servers) await s.close();
  });

  test('reCAPTCHA v3: a good score is a real message; a low score is spam answered "send it again"; the secret is nowhere kept or answered', async () => {
    process.env.RC_SECRET = SECRET;
    const v = fakeVendor((b) => ({ json: { success: true, score: b.response.startsWith('bot') ? 0.1 : 0.9, action: 'contact', hostname: SITE } }));
    const t = await boot({ kind: 'recaptcha-v3', siteKey: RC_KEY, env: 'RC', action: 'contact' }, v, RECAPTCHA_URL);
    const ok = await t.post(lead('g-recaptcha-response', 'human-1'));
    assert.equal(ok.status, 200, ok.text);
    assert.deepEqual([t.rows().at(-1).status, t.rows().at(-1).spam], ['new', null]);
    const bad = await t.post(lead('g-recaptcha-response', 'bot-1'));
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'Our spam check did not go through. Please reload the page and send the form again.');
    const m = t.rows().at(-1);
    assert.deepEqual([m.status, m.spam], ['spam', 'no-human']);
    assert.match(t.events(m.id)[0], /scored this visit 0\.1/);
    // the other field name (Turnstile's) is not a pass for this form
    const wrong = await t.post(lead('cf-turnstile-response', 'human-2'));
    assert.equal(wrong.status, 400);
    const everything = JSON.stringify([ok.text, bad.text, t.rows(), t.srv.app.db.prepare('SELECT * FROM form_events').all(), t.srv.app.db.prepare('SELECT * FROM audit').all()]);
    assert.ok(!everything.includes(SECRET), 'the secret is never kept or answered');
  });

  test('hCaptcha: a good pass is kept; no secret on the server: let through, and the history says the check did not run', async () => {
    process.env.HC_SECRET = SECRET;
    const v = fakeVendor((b) => (b.response.startsWith('good') ? { json: { success: true, hostname: SITE } } : { json: { success: false, 'error-codes': ['invalid-input-response'] } }));
    const t = await boot({ kind: 'hcaptcha', siteKey: HC_KEY, env: 'HC' }, v, HCAPTCHA_URL);
    assert.equal((await t.post(lead('h-captcha-response', 'good-1'))).status, 200);
    assert.equal(t.rows().at(-1).status, 'new');
    assert.equal((await t.post(lead('h-captcha-response', 'forged'))).status, 400);
    assert.equal(t.rows().at(-1).spam, 'no-human');
    delete process.env.HC_SECRET;
    const calls = v.calls.length;
    const r = await t.post(lead('h-captcha-response', ''));
    assert.equal(r.status, 200);
    assert.equal(t.rows().at(-1).status, 'new');
    assert.match(t.events(t.rows().at(-1).id).join('\n'), /HC_SECRET is not set on this server/);
    assert.equal(v.calls.length, calls, 'no secret: hCaptcha is not asked');
  });
  test('a vendor test secret on this (live) server: the message goes through marked, the vendor is not asked, and Site health says the check is not running', async () => {
    process.env.HC_SECRET = `0x${'0'.repeat(40)}`;
    const v = fakeVendor(() => ({ json: { success: true, hostname: 'dummy-key-pass' } }));
    const t = await boot({ kind: 'hcaptcha', siteKey: HC_KEY, env: 'HC' }, v, HCAPTCHA_URL);
    const r = await t.post(lead('h-captcha-response', 'anything'));
    assert.equal(r.status, 200, r.text);
    assert.equal(t.rows().at(-1).status, 'new');
    assert.match(t.events(t.rows().at(-1).id).join('\n'), /let through without the human check: a vendor test secret is set in HC_SECRET on this live server/);
    assert.equal(v.calls.length, 0);
    const admin = await as(t.srv, 'administrator');
    const h = (await admin.get('/site/health')).json.forms.human;
    assert.deepEqual(h.map((x) => [x.form, x.kind, x.state, x.reason, x.skipped24h]), [['contact', 'hcaptcha', 'test-secret', 'test-secret', 1]]);
    assert.match(h[0].problem, /test secret/);
    // a real secret: on, and nothing skipped
    process.env.HC_SECRET = SECRET;
    const ok = (await admin.get('/site/health')).json.forms.human[0];
    assert.deepEqual([ok.state, ok.problem], ['on', null]);
    delete process.env.HC_SECRET;
    assert.deepEqual(((x) => [x.state, x.reason])((await admin.get('/site/health')).json.forms.human[0]), ['off', 'no-secret']);
    process.env.HC_SECRET = HC_KEY;
    assert.deepEqual(((x) => [x.state, x.reason, /site key/.test(x.problem)])((await admin.get('/site/health')).json.forms.human[0]), ['off', 'site-key', true], 'the public key in the secret\'s place is named, not "no secret"');
    delete process.env.HC_SECRET;
  });
});
