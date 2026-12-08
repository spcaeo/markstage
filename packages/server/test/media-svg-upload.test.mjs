// An SVG goes through the media pipeline cleaned (media/svg.mjs): an upload, a release's picture, a zip, the media index
// and an AI agent's add_image all store the cleaned file, say what was removed, and never the original. And what is
// served says it cannot run: its own type, nosniff and a sandbox policy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { as, makeFixture, startServer } from './helpers.mjs';
import { indexExistingFiles } from '../src/media/index-files.mjs';
import { makeZip } from './forms-files-support.mjs';

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const HOSTILE = Buffer.from(`<?xml version="1.0"?><svg ${NS} viewBox="0 0 64 32" onload="alert(1)"><script>alert(document.cookie)</script><a href="javascript:alert(1)"><path d="M0 0h10v10z" fill="#c4f000"/></a><image href="https://evil.example/pixel.gif" width="1" height="1"/><style>@import url(https://evil.example/x.css);</style></svg>`);
const CLEAN = Buffer.from(`<svg ${NS} viewBox="0 0 24 24" width="24" height="24"><title>Tick</title><path d="M4 12l5 5L20 6" fill="none" stroke="#000" stroke-width="2"/></svg>`);
const upload = (c, name, bytes, type = 'application/octet-stream') => c.request('POST', `/media?filename=${encodeURIComponent(name)}`, { body: bytes, headers: { 'Content-Type': type } });

describe('SVG pictures in the media library', () => {
  let fx, srv, editor, admin;
  const stored = (r) => fs.readFileSync(path.join(fx.site, r.json.path), 'utf8');
  before(async () => {
    fx = makeFixture({ checks: false });
    srv = await startServer(fx, { clock: { now: Date.UTC(2026, 11, 7, 12) } });
    editor = await as(srv, 'editor', { authorSlug: 'ed' });
    admin = await as(srv, 'administrator');
  });
  after(() => srv.close());

  test('an upload is cleaned: the stored file is the cleaned one, the answer says what went, the size comes from the viewBox, it is committed', async () => {
    const r = await upload(editor, 'Company Logo.svg', HOSTILE, 'image/svg+xml');
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.type, 'image/svg+xml');
    assert.equal(r.json.path, 'src/assets/uploads/2026/12/company-logo.svg');
    assert.deepEqual([r.json.width, r.json.height], [64, 32]);
    assert.deepEqual(r.json.cleaned, ['a link (its content stays)', 'a script', 'a style with an outside address, an @import or a script', 'an outside address (href)', 'event handlers (onclick, onload, …)'].sort());
    const text = stored(r);
    assert.equal(text, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"><path d="M0 0h10v10z" fill="#c4f000"/></svg>`);
    assert.ok(!/script|javascript|evil|onload/.test(text), 'nothing of the original but its picture');
    assert.equal(r.json.bytes, Buffer.byteLength(text));
    assert.match(fx.git('log', '-1', '--format=%s', '--', r.json.path), /^Upload src\/assets\/uploads\/2026\/12\/company-logo\.svg/);
    const audit = srv.app.db.prepare("SELECT detail FROM audit WHERE action = 'media.upload' ORDER BY id DESC").get();
    assert.match(audit.detail, /"cleaned":5/);
  });

  test('a clean file says nothing was removed; the name and the browser\'s type are ignored (an SVG called .png is an .svg)', async () => {
    const r = await upload(editor, 'tick.png', CLEAN, 'image/png');
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.path, 'src/assets/uploads/2026/12/tick.svg');
    assert.equal(r.json.cleaned, undefined);
    assert.equal(stored(r), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><title>Tick</title><path d="M4 12l5 5L20 6" fill="none" stroke="#000" stroke-width="2"/></svg>`);
    assert.deepEqual([r.json.width, r.json.height], [24, 24]);
  });

  test('what cannot be made safe is refused in words, and nothing is written', async () => {
    const before = fx.git('rev-list', '--count', 'HEAD').trim();
    const bomb = Buffer.from(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]><svg ${NS}><text>&b;</text></svg>`);
    const a = await upload(editor, 'bomb.svg', bomb);
    assert.equal(a.status, 415);
    assert.match(a.json.message, /its own entities/);
    const b = await upload(editor, 'broken.svg', Buffer.from(`<svg ${NS}><g></svg>`));
    assert.equal(b.status, 415);
    assert.match(b.json.message, /does not match/);
    assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), before);
    assert.ok(!fs.existsSync(path.join(fx.site, 'src/assets/uploads/2026/12/bomb.svg')));
  });

  test('served as its own type with nosniff and a sandbox policy, so opened on its own it cannot run anything; it is in the picker for images', async () => {
    const r = await upload(editor, 'served.svg', CLEAN);
    const file = await editor.get(`/media/${r.json.id}/file`, { raw: true });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/svg+xml');
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(file.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    assert.equal(file.headers.get('content-disposition'), 'inline');
    assert.ok((await editor.get('/media?kind=image')).json.items.some((m) => m.id === r.json.id));
  });

  test('a zip of pictures: the SVG inside comes in cleaned', async () => {
    const zip = makeZip({ 'icons/hostile.svg': HOSTILE, 'icons/clean.svg': CLEAN });
    const r = await admin.request('POST', '/media/import/zip', { body: zip, headers: { 'Content-Type': 'application/zip' } });
    assert.ok([200, 201, 202].includes(r.status), r.text);
    await srv.app.jobs?.idle?.();
    const rows = srv.app.db.prepare("SELECT path, type FROM media WHERE path LIKE '%hostile%' OR path LIKE '%clean%'").all();
    assert.ok(rows.some((x) => x.type === 'image/svg+xml' && /hostile/.test(x.path)), JSON.stringify(rows));
    for (const x of rows.filter((y) => y.type === 'image/svg+xml')) assert.ok(!/<script|onload|evil/.test(fs.readFileSync(path.join(fx.site, x.path), 'utf8')), x.path);
  });

  test('the media index: a clean file is listed as it is; one with a script is left out with why; cleanSvg: true cleans it in place (not committed)', async () => {
    const dir = path.join(fx.site, 'src/assets/uploads/old');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'clean.svg'), CLEAN);
    fs.writeFileSync(path.join(dir, 'dirty.svg'), HOSTILE);
    fs.writeFileSync(path.join(dir, 'broken.svg'), `<svg ${NS}><g>`);
    // nothing to remove, but not the cleaner's own form (a comment and a DOCTYPE would be dropped): not called clean
    fs.writeFileSync(path.join(dir, 'commented.svg'), `<?xml version="1.0"?><!-- made by an editor --><svg ${NS}><path d="M0 0"/></svg>`);
    const dry = indexExistingFiles(srv.app, { dry: true });
    assert.deepEqual(dry.added.map((a) => a.path).filter((p) => p.includes('/old/')), ['src/assets/uploads/old/clean.svg']);
    const skipped = Object.fromEntries(dry.skipped.filter((s) => s.path.includes('/old/')).map((s) => [path.basename(s.path), s.reason]));
    assert.match(skipped['dirty.svg'], /a script.*cleanSvg|cleanSvg.*a script/s);
    assert.match(skipped['broken.svg'], /cannot be used/);
    assert.match(skipped['commented.svg'], /parts the cleaner rewrites/);
    assert.equal(fs.readFileSync(path.join(dir, 'dirty.svg')).equals(HOSTILE), true, 'a dry run, and a run without cleanSvg, leave files as they are');
    const r = await admin.post('/media/index', { cleanSvg: true });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.cleaned.map((c) => c.path).sort(), ['src/assets/uploads/old/commented.svg', 'src/assets/uploads/old/dirty.svg']);
    assert.ok(r.json.added.some((a) => a.path.endsWith('/old/dirty.svg') && a.type === 'image/svg+xml'));
    assert.ok(!/script|onload|evil/.test(fs.readFileSync(path.join(dir, 'dirty.svg'), 'utf8')));
    assert.ok(!r.json.added.some((a) => a.path.endsWith('broken.svg')), 'a file that cannot be made safe is never listed');
    assert.match(fx.git('status', '--porcelain', '-uall'), /uploads\/old\/dirty\.svg/, 'changed in the working copy, for the team to review and commit');
  });
});

describe('media.svg: false keeps the old rule', () => {
  let fx, srv, editor;
  before(async () => {
    fx = makeFixture({ checks: false });
    srv = await startServer(fx, { overrides: { media: { svg: false } } });
    editor = await as(srv, 'editor', { authorSlug: 'ed' });
  });
  after(() => srv.close());
  test('SVG is refused in words, as before', async () => {
    const r = await upload(editor, 'logo.svg', CLEAN);
    assert.equal(r.status, 415);
    assert.match(r.json.message, /SVG files are not accepted on this site/);
  });
});
