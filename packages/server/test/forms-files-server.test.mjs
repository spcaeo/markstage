// A visitor attaches a file to a form (forms/submit.mjs, forms/files.mjs, forms/multipart.mjs) and the team downloads it
// from the Inbox. Each threat of docs/API-INBOX.md "File upload" has its test here. Mail goes to a local sink.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { as, client, makeFixture, startServer } from './helpers.mjs';
import { readMessage, smtpSink } from './smtp-sink.mjs';
import { FILE_LIMITS } from '../src/forms/submit.mjs';
import { inTx } from '../src/db.mjs';
import { SITE, sitePost } from './forms-support.mjs';
import { SAMPLES, makeZip, siteMultipart } from './forms-files-support.mjs';

const CONFIG = `export default {
  siteName: 'Example Co',
  siteUrl: 'https://${SITE}',
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],
  forms: {
    contact: {
      label: 'Contact',
      fields: {
        name: { label: 'Name', required: true, max: 100 },
        email: { label: 'Email', type: 'email', required: true },
        comment: { label: 'Message', type: 'textarea', required: true, min: 14 },
        brief: { label: 'Project brief', type: 'file', accept: ['pdf', 'docx', 'png', 'txt'], maxBytes: 200000 },
      },
      honeypot: 'hp_website', started: 'started', perDay: 500, perHour: 5000, message: 'Stored',
    },
    quote: {
      label: 'Quote',
      fields: { name: { required: true }, email: { type: 'email', required: true }, comment: { type: 'textarea' }, deck: { type: 'file', accept: ['pdf'], maxBytes: 700000, required: true } },
      honeypot: 'hp_website', started: 'started', perDay: 500, perHour: 5000, fileDayMB: 1, message: 'Stored',
    },
    plain: { label: 'Plain', fields: { name: { required: true }, email: { type: 'email', required: true }, comment: { type: 'textarea' } }, perDay: 500, message: 'Stored' },
    tracked: { label: 'Tracked', fields: { name: { required: true }, email: { type: 'email', required: true } }, perDay: 500, perHour: 10, leads: { kind: 'skald', url: 'http://127.0.0.1:9/lead', env: 'TRACKED', vid: 'visitor_id' }, message: 'Stored' },
    share: { label: 'Share', fields: { name: { required: true }, email: { type: 'email', required: true }, deck: { type: 'file', accept: ['pdf'], maxBytes: 700000 } }, perDay: 500, perHour: 5000, fileDayMB: 10, message: 'Stored' },
    capped: { label: 'Capped', fields: { name: { required: true }, email: { type: 'email', required: true }, doc: { type: 'file', accept: ['pdf'] } }, perDay: 1, message: 'Stored' },
    bundle: { label: 'Bundle', fields: { name: { required: true }, email: { type: 'email', required: true }, files: { type: 'file', accept: ['pdf', 'txt', 'zip', 'doc'], maxBytes: 700000 } }, perDay: 500, perHour: 5000, message: 'Stored' },
    keep: { label: 'Keep', fields: { name: { required: true }, email: { type: 'email', required: true }, doc: { type: 'file', accept: ['pdf'] } }, perDay: 500, keepDays: 1, message: 'Stored' },
  },
};
`;

const until = async (f, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timed out');
};

describe('file upload on a site form', () => {
  let fx, srv, sink, clock, ed, author, admin;
  let n = 0;
  const rows = () => srv.app.db.prepare('SELECT * FROM form_messages ORDER BY at, rowid').all();
  // the message stored last (not the latest by time: some tests move the clock)
  const latest = () => srv.app.db.prepare('SELECT * FROM form_messages ORDER BY rowid DESC LIMIT 1').get();
  const fileRows = () => srv.app.db.prepare('SELECT * FROM form_files ORDER BY rowid').all();
  const dir = () => path.join(fx.data, 'form-files');
  const onDisk = () => (fs.existsSync(dir()) ? fs.readdirSync(dir()) : []);
  const fields = (over = {}) => ({ name: 'Jane Doe', email: `jane${++n}@client.example`, comment: 'We need our boards moved from Asana, about 40 projects.', hp_website: '', started: String(clock.now - 20_000), ...over });
  const send = (form, { files = [], headers = {}, ...rest } = {}) => siteMultipart(srv.port, `/markstage/forms/${form}`, { fields: rest.fields ?? fields(), files, headers: { 'X-Forwarded-For': `203.0.113.${(++n % 250) + 1}`, ...headers }, ...rest });
  const brief = (data = SAMPLES.pdf(), filename = 'brief.pdf', field = 'brief', type) => ({ field, filename, data, type });

  before(async () => {
    clock = { now: Date.parse('2026-12-07T10:00:00Z') };
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Forms with a file');
    sink = await smtpSink();
    srv = await startServer(fx, { clock, overrides: { collections: [], siteHosts: [SITE], trustProxy: true, notify: { email: { host: '127.0.0.1', port: sink.port, security: 'none', from: 'Sales <sales@example.test>', to: ['team@example.test'] } } } });
    ed = await as(srv, 'editor');
    admin = await as(srv, 'administrator');
    author = await as(srv, 'author', { authorSlug: 'alice' });
  });
  after(async () => {
    await new Promise((r) => setTimeout(r, 200));
    await srv.close();
    await sink.close();
  });

  test('a visitor attaches a PDF: kept in the data folder (not the site), the team is mailed with its name, the editor downloads the same bytes', async () => {
    const pdf = SAMPLES.pdf();
    const r = await send('contact', { files: [brief(pdf, 'Q4 brief.PDF', 'brief', 'text/html')] });
    assert.equal(r.status, 200, r.text);
    const m = latest();
    assert.equal(m.status, 'new');
    assert.equal(JSON.parse(m.fields).brief, `Q4 brief.pdf (PDF, ${pdf.length} B)`, 'the kind and the extension come from the bytes, not the name or the browser');
    const [f] = fileRows();
    assert.deepEqual([f.message_id, f.field, f.name, f.type, f.bytes], [m.id, 'brief', 'Q4 brief', 'pdf', pdf.length]);
    // outside the site's folder, mode 0600, named by a random id, holding exactly the bytes
    const file = path.join(dir(), f.id);
    assert.ok(fs.readFileSync(file).equals(pdf));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(dir()).mode & 0o777, 0o700);
    assert.ok(!file.startsWith(fx.site), 'never in the repo or the web root');
    assert.match(f.id, /^ff_[A-Za-z0-9_-]+$/);
    // the team mail names the file and links the Inbox; the bytes are not in the mail
    const mails = await until(() => (sink.messages.length >= 1 ? sink.messages.map((x) => readMessage(x.data)) : null));
    const team = mails.find((x) => x.headers.to === 'team@example.test');
    assert.ok(team.body.includes(`Project brief: Q4 brief.pdf (PDF, ${pdf.length} B)`));
    assert.ok(team.body.includes(`#/inbox?open=${m.id}`));
    assert.ok(!team.body.includes('%PDF-1.4'));
    // the Inbox lists it; the download is as a download, never in the page
    const detail = (await ed.get(`/inbox/${m.id}`)).json;
    assert.deepEqual(detail.files, [{ id: f.id, field: 'brief', name: 'Q4 brief.pdf', type: 'application/pdf', label: 'PDF', size: pdf.length, url: `/inbox/${m.id}/files/${f.id}` }]);
    assert.equal(detail.fields.find((x) => x.key === 'brief').value, `Q4 brief.pdf (PDF, ${pdf.length} B)`);
    const dl = await ed.get(`/inbox/${m.id}/files/${f.id}`, { raw: true });
    assert.equal(dl.status, 200);
    assert.ok(Buffer.from(await dl.res.arrayBuffer()).equals(pdf));
    assert.equal(dl.headers.get('content-type'), 'application/pdf');
    assert.match(dl.headers.get('content-disposition'), /^attachment; filename="Q4 brief\.pdf"; filename\*=UTF-8''Q4%20brief\.pdf$/);
    assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dl.headers.get('content-security-policy'), /sandbox/);
    assert.match(dl.headers.get('cache-control'), /no-store/);
    const audit = srv.app.db.prepare("SELECT * FROM audit WHERE action = 'inbox.file' ORDER BY id DESC").get();
    assert.equal(audit.target, m.id);
    assert.ok(!audit.detail.includes('Q4'), 'the visitor\'s file name is not in the audit log');
  });

  test('threat: who may download: editors and above only; another message\'s file, a made-up id and a path in the id are 404, never a file', async () => {
    const m = rows().find((x) => JSON.parse(x.fields).brief);
    const f = fileRows()[0];
    assert.equal((await author.get(`/inbox/${m.id}/files/${f.id}`, { raw: true })).status, 403);
    assert.equal((await client(srv.base).get(`/inbox/${m.id}/files/${f.id}`, { raw: true })).status, 401, 'signed out');
    assert.equal((await admin.get(`/inbox/${m.id}/files/${f.id}`, { raw: true })).status, 200);
    const other = rows().find((x) => x.id !== m.id) ?? (await send('contact', { files: [] }), latest());
    for (const id of [f.id, 'ff_madeUpIdThatIsNotThere', '..%2F..%2Fconfig.json', '..%2F..%2F..%2Fetc%2Fpasswd', f.id + '%00', 'ff_']) {
      const r = await ed.get(`/inbox/${other.id}/files/${id}`, { raw: true });
      assert.equal(r.status, 404, id);
    }
    assert.equal((await ed.get(`/inbox/nope/files/${f.id}`, { raw: true })).status, 404);
  });

  test('threat: a name never reaches a path: ../ and \\ and a null byte become a plain label, and the file lands under its random id', async () => {
    const before = onDisk().length;
    const r = await send('contact', { files: [brief(SAMPLES.pdf(), '../../../../etc/cron.d/x\0.pdf'), ] });
    assert.equal(r.status, 200, r.text);
    assert.equal(onDisk().length, before + 1);
    const f = fileRows().at(-1);
    assert.equal(f.name, 'x');
    for (const bad of ['/etc', 'cron.d']) assert.ok(!onDisk().some((x) => x.includes(bad)));
    assert.ok(!fs.existsSync(path.join(fx.data, 'cron.d')));
  });

  test('threat: checked by content, not by name: an HTML page called brief.pdf, a program called .png, an SVG, a macro Word file are all refused and nothing is kept', async () => {
    const before = [rows().length, onDisk().length];
    const evil = [
      ['brief.pdf', Buffer.from('<!doctype html><script>alert(document.cookie)</script>'), 'application/pdf'],
      ['photo.png', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300)]), 'image/png'],
      ['logo.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'image/svg+xml'],
      ['run.docx', makeZip({ '[Content_Types].xml': Buffer.from('<x/>'), 'word/document.xml': Buffer.from('<x/>'), 'word/vbaProject.bin': Buffer.from('macro') }), 'application/octet-stream'],
      ['notes.txt', Buffer.from('<img src=x onerror=alert(1)>'), 'text/plain'],
      ['x.gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(30)]), 'image/gif'], // a real GIF, but this form takes no GIF
    ];
    for (const [filename, data, type] of evil) {
      const r = await send('contact', { files: [brief(data, filename, 'brief', type)] });
      assert.equal(r.status, 400, filename);
      assert.match(r.json.fields.brief, /^Project brief: this kind of file is not accepted/, filename);
    }
    assert.deepEqual([rows().length, onDisk().length], before, 'nothing kept');
  });

  test('threat: size: over the field\'s maxBytes is refused in words; a body over the form\'s limit is 413 before it is read; a form with no file keeps its 64 KB', async () => {
    const before = [rows().length, onDisk().length];
    const big = Buffer.concat([SAMPLES.pdf(), Buffer.alloc(200_001)]);
    const r = await send('contact', { files: [brief(big)] });
    assert.equal(r.status, 400);
    assert.match(r.json.fields.brief, /is too large \(at most 195 KB\)/);
    const huge = await send('contact', { files: [brief(Buffer.concat([SAMPLES.pdf(), Buffer.alloc(900_000)]))] });
    assert.equal(huge.status, 413);
    const plain = await send('plain', { files: [], fields: { ...fields(), comment: 'x'.repeat(70_000) } });
    assert.equal(plain.status, 413, 'a form with no file field: 64 KB');
    // a form that takes files takes a bigger body only as multipart: its text sent as a plain post or JSON keeps the 64 KB
    const asForm = await sitePost(srv.port, '/markstage/forms/contact', { ...fields(), comment: 'x'.repeat(100_000) }, { headers: { 'X-Forwarded-For': '198.51.100.31' } });
    assert.equal(asForm.status, 413, 'urlencoded');
    const asJson = await sitePost(srv.port, '/markstage/forms/contact', JSON.stringify({ ...fields(), comment: 'x'.repeat(100_000) }), { headers: { 'X-Forwarded-For': '198.51.100.32' } });
    assert.equal(asJson.status, 413, 'JSON');
    assert.deepEqual([rows().length, onDisk().length], before);
  });

  test('threat: only the form\'s own file fields take a file; a second file for one field, a file in a text field, a file for a form with none are refused', async () => {
    const before = [rows().length, onDisk().length];
    assert.equal((await send('contact', { files: [brief(), brief()] })).status, 400, 'two for one field');
    assert.equal((await send('contact', { files: [brief(SAMPLES.pdf(), 'a.pdf', 'comment')] })).status, 400, 'a file where text goes');
    assert.equal((await send('contact', { files: [brief(SAMPLES.pdf(), 'a.pdf', 'other')] })).status, 400, 'a field the form does not have');
    assert.equal((await send('plain', { files: [brief()] })).status, 400, 'a form with no file field');
    assert.deepEqual([rows().length, onDisk().length], before);
  });

  test('a file field can be optional or required; a browser with no file chosen sends an empty part, which is no file; a plain post has none', async () => {
    const empty = await send('contact', { files: [brief(Buffer.alloc(0), '')] });
    assert.equal(empty.status, 200, empty.text);
    assert.equal(JSON.parse(latest().fields).brief, '');
    const urlenc = await sitePost(srv.port, '/markstage/forms/contact', { ...fields(), brief: 'brief.pdf' }, { headers: { 'X-Forwarded-For': '198.51.100.9' } });
    assert.equal(urlenc.status, 200, 'a file field posted as text is no file, and is not kept as one');
    assert.equal(JSON.parse(latest().fields).brief, '');
    const need = await send('quote', { files: [] });
    assert.equal(need.status, 400);
    assert.equal(need.json.fields.deck, 'deck is required.');
    assert.equal((await sitePost(srv.port, '/markstage/forms/quote', fields(), { headers: { 'X-Forwarded-For': '198.51.100.10' } })).status, 400);
    assert.equal((await send('quote', { files: [{ ...brief(SAMPLES.pdf(), 'deck.pdf', 'deck') }] })).status, 200);
  });

  test('threat: spam keeps no file: a filled honeypot or a missing start time is answered like a message, and nothing is written', async () => {
    const before = onDisk().length;
    const trap = await send('contact', { fields: fields({ hp_website: 'http://spam.example' }), files: [brief()] });
    assert.equal(trap.status, 200);
    assert.equal(latest().status, 'spam');
    const nopage = await send('contact', { fields: { ...fields(), started: '' }, files: [brief()] });
    assert.equal(nopage.status, 200);
    assert.equal(latest().spam, 'no-page');
    assert.equal(onDisk().length, before);
    assert.equal(fileRows().filter((f) => f.message_id === latest().id).length, 0);
  });

  test('the same message sent twice in a minute is kept once, and its file once', async () => {
    const same = fields({ email: 'twice@client.example' });
    const a = await send('contact', { fields: same, files: [brief()], headers: { 'X-Forwarded-For': '198.51.100.40' } });
    const before = [rows().length, onDisk().length];
    const b = await send('contact', { fields: same, files: [brief()], headers: { 'X-Forwarded-For': '198.51.100.40' } });
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.deepEqual([rows().length, onDisk().length], before);
  });

  test('threat: a message that is refused (a bad field) leaves no file behind', async () => {
    const before = onDisk().length;
    const r = await send('contact', { fields: fields({ email: 'not-an-email' }), files: [brief()] });
    assert.equal(r.status, 400);
    assert.equal(onDisk().length, before);
  });

  test('threat: a flood of uploads from one connection is limited (429), and a slow or stalled upload cannot hold the server', async () => {
    const was = { ...FILE_LIMITS };
    try {
      // big posts from one address, an hour: the 31st is refused, other addresses are not
      FILE_LIMITS.postsPerHour = 4;
      const ip = '192.0.2.77';
      const post = () => send('contact', { files: [brief(Buffer.concat([Buffer.from('<html>'), Buffer.alloc(70_000)]), 'a.pdf')], headers: { 'X-Forwarded-For': ip } });
      for (let i = 0; i < 4; i++) assert.equal((await post()).status, 400);
      assert.equal((await post()).status, 429);
      assert.equal((await send('contact', { files: [brief()], headers: { 'X-Forwarded-For': '192.0.2.78' } })).status, 200);
      // a post with a small body is not counted
      assert.equal((await send('contact', { files: [brief()], headers: { 'X-Forwarded-For': ip } })).status, 200, 'a small body from a limited address still goes: it costs nothing');
    } finally {
      Object.assign(FILE_LIMITS, was);
    }
  });

  test('threat: too many uploads in flight at once (by their size in all): the next is 503; one that stalls is cut off with 408 and frees its place', async () => {
    const was = { ...FILE_LIMITS };
    const open = [];
    try {
      FILE_LIMITS.inFlightBytes = 500_000;
      FILE_LIMITS.readMs = 800;
      // a visitor whose upload stalls: headers and a few bytes, then nothing. `ended` is the status the server finally gives
      const ended = [];
      const slow = () =>
        new Promise((resolve) => {
          ended.push(
            new Promise((done) => {
              const req = http.request({ host: '127.0.0.1', port: srv.port, path: '/markstage/forms/contact', method: 'POST', headers: { Host: SITE, Origin: `https://${SITE}`, 'Content-Type': 'multipart/form-data; boundary=zz', 'Content-Length': 150000, 'X-Forwarded-For': `203.0.113.${100 + open.length}` } }, (res) => {
                res.resume();
                res.on('end', () => done(res.statusCode));
              });
              req.on('error', () => done('closed'));
              req.write('--zz\r\n');
              open.push(req);
              req.on('socket', () => setTimeout(resolve, 150));
            }),
          );
        });
      await Promise.all([slow(), slow(), slow()]);
      const busy = await send('contact', { files: [brief(Buffer.alloc(80_000, 1))] });
      assert.equal(busy.status, 503);
      assert.match(busy.json.error, /busy/);
      // they stall: after the read time each is answered 408, and the places are free again
      assert.deepEqual(await Promise.all(ended), [408, 408, 408]);
      assert.equal((await send('contact', { files: [brief()] })).status, 200);
    } finally {
      for (const r of open) r.destroy();
      Object.assign(FILE_LIMITS, was);
    }
  });

  test('threat: file space: past the form\'s day (fileDayMB) the message is kept WITHOUT its file and the visitor is told so (never a 503 for a real visitor); the administrators are told once', async () => {
    const big = () => Buffer.concat([SAMPLES.pdf(), Buffer.alloc(600_000)]);
    const first = await send('quote', { files: [brief(big(), 'a.pdf', 'deck')], headers: { 'X-Forwarded-For': '192.0.2.1' } });
    assert.equal(first.status, 200);
    assert.ok(fileRows().some((f) => f.form === 'quote' && f.name === 'a'));
    const before = [rows().length, onDisk().length];
    // another address and another network: the form's own 1 MB is what is left to share, and it is used
    const r = await send('quote', { files: [brief(big(), 'b.pdf', 'deck')], headers: { 'X-Forwarded-For': '198.18.0.1' } });
    assert.equal(r.status, 200, 'the message is taken');
    assert.match(r.json.message, /We could not keep your file right now/);
    assert.equal(r.json.fileKept, false);
    assert.equal(rows().length, before[0] + 1);
    assert.equal(onDisk().length, before[1], 'no file was written');
    const m = latest();
    assert.match(JSON.parse(m.fields).deck, /^b\.pdf \(PDF, [\d.]+ (KB|MB), not kept\)$/);
    assert.match(srv.app.db.prepare('SELECT change FROM form_events WHERE message_id = ? ORDER BY id').all(m.id).map((e) => e.change).join('\n'), /the file was not kept: the form's 1 MB of file space for the day is used up/);
    assert.deepEqual(fileRows().filter((f) => f.message_id === m.id), []);
    const told = srv.app.db.prepare("SELECT * FROM notices WHERE kind = 'form.held' AND text LIKE '%file that was not kept%'").all();
    assert.ok(told.length >= 1);
    // a message without a file never notices
    assert.equal((await send('plain', { files: [] })).status, 200);
    // tomorrow it is open again
    clock.now += 25 * 3600_000;
    assert.equal((await send('quote', { fields: fields({ started: String(clock.now - 20_000) }), files: [brief(big(), 'c.pdf', 'deck')] })).json.fileKept, undefined);
    clock.now -= 25 * 3600_000; // (sessions are on the same clock)
  });

  test('threat: one address, or one network (an IPv4 /24, an IPv6 /64), cannot use the whole day (an IPv4 /24 or an IPv6 /48 is one network): each may use a quarter of it, and its next file is not kept; others still are', async () => {
    const q = (ip) => send('share', { files: [brief(Buffer.concat([SAMPLES.pdf(), Buffer.alloc(600_000)]), 'x.pdf', 'deck')], headers: { 'X-Forwarded-For': ip } });
    const kept = async (ip) => (await q(ip)).json.fileKept !== false;
    clock.now += 50 * 3600_000; // a day with nothing in it
    try {
      // share: 10 MB a day, so a quarter is 2.5 MB: four files of 600 KB fit, the fifth does not
      for (let i = 0; i < 4; i++) assert.equal(await kept('198.51.100.10'), true, `file ${i + 1} of one address`);
      assert.equal(await kept('198.51.100.10'), false, 'the same address: its share is used');
      assert.equal(await kept('198.51.100.11'), false, 'another address on the same /24: the network\'s share is used');
      assert.equal(await kept('203.0.113.50'), true, 'another network: its own share');
      for (let i = 0; i < 4; i++) assert.equal(await kept('2001:db8:aa:1::1'), true, `file ${i + 1} of one IPv6 address`);
      assert.equal(await kept('2001:db8:aa:1::2'), false, 'another address in the same /64');
      assert.equal(await kept('2001:db8:aa:2::1'), false, 'another /64 in the same /48 (a host gives one customer a /56 or a /48): the network\'s share is used');
      assert.equal(await kept('2001:db8:bb:1::1'), true, 'another /48');
      assert.match(srv.app.db.prepare('SELECT change FROM form_events WHERE message_id IN (SELECT id FROM form_messages WHERE form = ?) AND change LIKE ? ORDER BY id DESC').get('share', 'the file was not kept%').change, /share of the day's file space/);
    } finally {
      clock.now -= 50 * 3600_000;
    }
  });

  test('threat: a nearly full disk: files are not kept (the message is), whatever the form\'s space', async () => {
    const was = { ...FILE_LIMITS };
    try {
      FILE_LIMITS.minFreePercent = 101;
      const before = onDisk().length;
      const r = await send('contact', { files: [brief()] });
      assert.equal(r.status, 200);
      assert.equal(r.json.fileKept, false);
      assert.equal(onDisk().length, before);
      assert.match(srv.app.db.prepare('SELECT change FROM form_events WHERE message_id = ?').all(latest().id).map((e) => e.change).join(), /the server's disk is nearly full/);
    } finally {
      Object.assign(FILE_LIMITS, was);
    }
  });

  test('a file is written (and hashed) before the write transaction, and only listed inside it: the database lock is never held for a big write', async () => {
    const f = srv.app.forms.files;
    const seen = { write: null, record: null };
    const { write, record } = f;
    f.write = function (...a) {
      seen.write = inTx(srv.app.db);
      return write.apply(this, a);
    };
    f.record = function (...a) {
      seen.record = inTx(srv.app.db);
      return record.apply(this, a);
    };
    try {
      assert.equal((await send('contact', { files: [brief()] })).status, 200);
    } finally {
      Object.assign(f, { write, record });
    }
    assert.deepEqual(seen, { write: false, record: true });
  });

  test('threat: a message that will be refused writes no file at all: a bad field, or a daily limit, is decided before the disk is touched', async () => {
    const f = srv.app.forms.files;
    const { write } = f;
    let writes = 0;
    f.write = function (...a) {
      writes++;
      return write.apply(this, a);
    };
    try {
      assert.equal((await send('contact', { fields: fields({ email: 'not-an-email' }), files: [brief()] })).status, 400);
      assert.equal(writes, 0, 'a bad field');
      const same = { name: 'C', email: 'capped@client.example' };
      assert.equal((await send('capped', { fields: same, files: [brief(SAMPLES.pdf(), 'a.pdf', 'doc')], headers: { 'X-Forwarded-For': '192.0.2.50' } })).status, 200);
      assert.equal(writes, 1);
      assert.equal((await send('capped', { fields: same, files: [brief(SAMPLES.pdf(), 'b.pdf', 'doc')], headers: { 'X-Forwarded-For': '192.0.2.51' } })).status, 429, 'the same email again today');
      assert.equal(writes, 1, 'the limit is read before the file is written');
    } finally {
      f.write = write;
    }
  });

  test('threat: files are kept for a while, not for ever: after fileKeepDays (90) the file goes and its message stays, with a line in its history', async () => {
    await send('contact', { files: [brief()] });
    const m = latest();
    const f = fileRows().find((x) => x.message_id === m.id);
    clock.now += 89 * 86_400_000;
    srv.app.forms.sweep();
    assert.ok(fs.existsSync(path.join(dir(), f.id)), 'not yet');
    clock.now += 2 * 86_400_000;
    srv.app.forms.sweep();
    assert.ok(!fs.existsSync(path.join(dir(), f.id)));
    assert.equal(fileRows().filter((x) => x.id === f.id).length, 0);
    assert.ok(rows().some((x) => x.id === m.id), 'the message stays');
    assert.match(srv.app.db.prepare('SELECT change FROM form_events WHERE message_id = ? ORDER BY id DESC').get(m.id).change, /the file brief\.pdf was removed after 90 days/);
    // a form that left the config keeps the default, and its files go too
    await send('contact', { files: [brief()] });
    const orphan = fileRows().at(-1);
    srv.app.db.prepare("UPDATE form_files SET form = 'gone-form' WHERE id = ?").run(orphan.id);
    clock.now += 91 * 86_400_000;
    srv.app.forms.sweep();
    assert.ok(!fs.existsSync(path.join(dir(), orphan.id)), 'the file of a form that is no longer configured');
    clock.now -= 91 * 86_400_000;
    clock.now -= 91 * 86_400_000;
  });

  test('threat: the text of a multipart post is held to 64 KB together (a form with big files has room for big bodies, not for big text)', async () => {
    const before = rows().length;
    const r = await send('contact', { fields: { ...fields(), comment: 'x'.repeat(70_000) }, files: [] });
    assert.equal(r.status, 413);
    assert.equal(rows().length, before);
  });

  test('threat: a post the memory budget refused is not counted against the hour: only posts that were read are', async () => {
    const was = { ...FILE_LIMITS };
    try {
      FILE_LIMITS.postsPerHour = 3;
      const ip = '192.0.2.99';
      const post = () => send('contact', { files: [brief(Buffer.concat([Buffer.from('<html>'), Buffer.alloc(70_000)]), 'a.pdf')], headers: { 'X-Forwarded-For': ip } });
      FILE_LIMITS.inFlightBytes = 1000;
      for (let i = 0; i < 6; i++) assert.equal((await post()).status, 503, 'busy, and not counted');
      FILE_LIMITS.inFlightBytes = was.inFlightBytes;
      for (let i = 0; i < 3; i++) assert.equal((await post()).status, 400, `post ${i + 1} of the hour`);
      assert.equal((await post()).status, 429);
    } finally {
      Object.assign(FILE_LIMITS, was);
    }
  });

  test('threat: a held message keeps a visitor id of at most 200 characters (what the lead hook will be told)', async () => {
    for (let i = 0; i < 12; i++) {
      const r = await send('tracked', { fields: { name: 'T', email: `t${i}@client.example`, visitor_id: 'v'.repeat(500) }, files: [] });
      assert.equal(r.status, 200, r.text);
    }
    const last = srv.app.db.prepare("SELECT * FROM form_messages WHERE form = 'tracked' AND status = 'held' ORDER BY rowid DESC LIMIT 1").get();
    assert.ok(last, 'the 11th and 12th were held');
    assert.equal(JSON.parse(last.meta).lead.vid.length, 200);
  });

  test('retention: a person deleting the message, or keepDays, removes the file at once; a file with no message goes at the next sweep, but not a brand-new one', async () => {
    // delete by hand
    await send('contact', { files: [brief()] });
    const m = latest();
    const f = fileRows().find((x) => x.message_id === m.id);
    assert.ok(fs.existsSync(path.join(dir(), f.id)));
    assert.equal((await ed.del(`/inbox/${m.id}`)).status, 403, 'an editor may not delete');
    assert.equal((await admin.del(`/inbox/${m.id}`)).status, 200);
    assert.ok(!fs.existsSync(path.join(dir(), f.id)));
    assert.equal(fileRows().filter((x) => x.id === f.id).length, 0);
    // keepDays: 1
    await send('keep', { fields: { name: 'K', email: 'k@client.example' }, files: [brief(SAMPLES.pdf(), 'k.pdf', 'doc')] });
    const k = latest();
    const kf = fileRows().find((x) => x.message_id === k.id);
    clock.now += 2 * 86_400_000;
    srv.app.forms.sweep();
    clock.now -= 2 * 86_400_000;
    assert.ok(!rows().some((x) => x.id === k.id));
    assert.ok(!fs.existsSync(path.join(dir(), kf.id)));
    // orphans
    fs.writeFileSync(path.join(dir(), 'ff_orphanOldOne'), 'x');
    fs.writeFileSync(path.join(dir(), 'ff_orphanNewOne'), 'x');
    fs.utimesSync(path.join(dir(), 'ff_orphanOldOne'), new Date(clock.now - 3600_000), new Date(clock.now - 3600_000));
    fs.utimesSync(path.join(dir(), 'ff_orphanNewOne'), new Date(clock.now - 60_000), new Date(clock.now - 60_000));
    srv.app.forms.sweep();
    assert.ok(!fs.existsSync(path.join(dir(), 'ff_orphanOldOne')));
    assert.ok(fs.existsSync(path.join(dir(), 'ff_orphanNewOne')), 'a file less than ten minutes old may belong to a message being stored');
    fs.rmSync(path.join(dir(), 'ff_orphanNewOne'));
  });

  test('a file the disk no longer has (a restore without it) is a plain 404 in words', async () => {
    await send('contact', { files: [brief()] });
    const m = latest();
    const f = fileRows().find((x) => x.message_id === m.id);
    fs.rmSync(path.join(dir(), f.id));
    const r = await ed.get(`/inbox/${m.id}/files/${f.id}`);
    assert.equal(r.status, 404);
    assert.match(r.json.message, /no longer on this server/);
  });

  test('the secrets and the visitor\'s words are not in the audit log: only ids', async () => {
    const all = JSON.stringify(srv.app.db.prepare("SELECT * FROM audit WHERE action LIKE 'inbox.%' OR action LIKE 'forms.%'").all());
    assert.ok(!/\.pdf|Q4 brief|cron/.test(all));
  });

  test('a form that names zip takes a plain zip of its kinds, and refuses one with a file hidden from its directory', async () => {
    const ok = await send('bundle', { files: [brief(makeZip({ 'docs/a.pdf': SAMPLES.pdf(), 'notes.txt': Buffer.from('hi') }), 'docs.zip', 'files')] });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(fileRows().at(-1).type, 'zip');
    const before = [rows().length, onDisk().length];
    // a local entry at the start that the directory does not list: a Mac unzipper unpacks it
    const z = makeZip({ 'evil.cmd': Buffer.from('calc'), 'notes.txt': Buffer.from('hi') });
    const cd = z.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const len = 46 + z.readUInt16LE(cd + 28) + z.readUInt16LE(cd + 30) + z.readUInt16LE(cd + 32);
    const hidden = Buffer.concat([z.subarray(0, cd), z.subarray(cd + len)]);
    const end = hidden.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    hidden.writeUInt16LE(1, end + 8);
    hidden.writeUInt16LE(1, end + 10);
    hidden.writeUInt32LE(hidden.readUInt32LE(end + 12) - len, end + 12);
    const bad = await send('bundle', { files: [brief(hidden, 'notes.zip', 'files')] });
    assert.equal(bad.status, 400);
    assert.match(bad.json.fields.files, /this kind of file is not accepted/, 'the visitor is told plainly; the reason stays on the server');
    assert.deepEqual([rows().length, onDisk().length], before, 'nothing kept');
  });
});

