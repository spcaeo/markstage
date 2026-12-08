// The built-in redirects (`redirects: true`, docs/REDIRECTS.md): the shipped hook over src/site/redirects.json (add, list,
// remove, refusals in words, the old-id rows kept off the list), the Redirects screen's routes over it, and the import of
// Rank Math / Redirection CSV and the old-id list: a dry run writes nothing, a row that cannot be a redirect is named,
// an address the site already redirects elsewhere keeps its place unless asked, and the import is one commit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCore } from '../src/content/converter.mjs';
import { importLines } from '../src/redirects/cli.mjs';
import { as, makeFixture, readFile, startServer } from './helpers.mjs';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/redirects/builtin.mjs');
const FILE = 'src/site/redirects.json';

/** The shipped hook as a site's host would run it: argv, one JSON line on stdin, in the repo. */
function hook(cwd, payload, file = FILE) {
  const r = execFileSync(process.execPath, [HOOK, file], { cwd, input: `${JSON.stringify(payload)}\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return r.trim() ? JSON.parse(r.trim().split('\n').at(-1)) : null;
}
const fails = (cwd, payload, file = FILE) => {
  try {
    hook(cwd, payload, file);
  } catch (e) {
    return { code: e.status, out: JSON.parse(String(e.stdout).trim().split('\n').at(-1)) };
  }
  assert.fail('the hook should have refused');
};

const CSV = [
  'source,target,regex,code,type,hits,title,status',
  '/old-a/,/new-a/,0,301,url,5,,enabled',
  '/old-b/,/new-b/,0,302,url,0,,enabled',
  '/blog/(.*),/news/$1,1,301,url,0,,enabled',
  '/gone/,,0,410,url,0,,enabled',
  '/already/,/somewhere-else/,0,301,url,0,,enabled',
].join('\n');

describe('the shipped hook, by itself', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'ms-builtin-'));
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('an empty store lists nothing and writes nothing', () => {
    assert.deepEqual(hook(dir, { action: 'list' }), { redirects: [] });
    assert.ok(!fs.existsSync(path.join(dir, FILE)));
  });

  test('add writes the file, one redirect to a line; the same address again changes its new address and keeps its status', () => {
    hook(dir, { redirects: [{ from: '/a/', to: '/b/' }, { from: '/c/', to: 'https://other.example/x', status: 302 }, { from: '/?p=12', to: '/b/' }] });
    assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), '{\n  "redirects": [\n    {"from":"/a/","to":"/b/"},\n    {"from":"/c/","to":"https://other.example/x","status":302},\n    {"from":"/?p=12","to":"/b/"}\n  ]\n}\n');
    hook(dir, { redirects: [{ from: '/c', to: '/d/' }] });
    assert.deepEqual(hook(dir, { action: 'list' }).redirects, [{ from: '/a/', to: '/b/', status: 301 }, { from: '/c/', to: '/d/', status: 302 }]);
  });

  test('list leaves the old-id addresses off the screen; they stay in the file, and remove takes by address', () => {
    assert.ok(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')).redirects.some((r) => r.from === '/?p=12'));
    hook(dir, { action: 'remove', from: ['/a'] });
    assert.deepEqual(hook(dir, { action: 'list' }).redirects.map((r) => r.from), ['/c/']);
    assert.ok(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')).redirects.some((r) => r.from === '/?p=12'));
  });

  test('a row that cannot be a redirect is refused in words, with nothing written', () => {
    const was = fs.readFileSync(path.join(dir, FILE), 'utf8');
    const r = fails(dir, { redirects: [{ from: 'no-slash', to: '/x/' }, { from: '/ok/', to: 'javascript:alert(1)' }, { from: '/same/', to: '/same' }, { from: '/s/', to: '/t/', status: 200 }] });
    assert.equal(r.code, 1);
    assert.equal(r.out.issues.length, 4);
    assert.match(r.out.issues[0].message, /no-slash: Start with one \//);
    assert.match(r.out.issues[2].message, /leads to itself/);
    assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), was);
  });

  test('the file must be inside the repo, and a store that is not JSON is refused', () => {
    assert.throws(() => hook(dir, { action: 'list' }, '../outside.json'), /inside the site repo/);
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ nope');
    assert.match(fails(dir, { action: 'list' }, 'broken.json').out.issues[0].message, /not valid JSON/);
  });
});

describe('on a server', () => {
  let fx, srv, ed;
  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default {\n  siteUrl: 'https://example.com',\n  redirects: true,\n  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],\n};\n`);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Built-in redirects');
    srv = await startServer(fx, { overrides: { collections: [] }, core: await loadCore() });
    ed = await as(srv, 'editor');
  });
  after(() => srv.close());
  const list = async () => (await ed.get('/site/redirects')).json;

  test('the Redirects screen is on and lists what the shipped hook keeps; adding one is one commit in src/site/redirects.json', async () => {
    const l = await list();
    assert.deepEqual([l.on, l.canList, l.redirects], [true, true, []]);
    const r = await ed.post('/site/redirects', { from: '/first/', to: '/blog/hello-world/' });
    assert.ok([200, 202].includes(r.status), r.text);
    await srv.app.jobs.idle();
    assert.equal(JSON.parse(readFile(fx, FILE)).redirects[0].from, '/first/');
    assert.equal(fx.git('log', '-1', '--format=%s', '--', FILE).trim(), 'Redirect /first/ to /blog/hello-world/');
    assert.equal((await list()).redirects.length, 1);
  });

  test('import, dry: what would change is said and nothing is written; rows that cannot be redirects are named', async () => {
    const was = readFile(fx, FILE);
    const head = fx.git('rev-parse', 'HEAD').trim();
    await ed.post('/site/redirects', { from: '/already/', to: '/blog/hello-world/' });
    await srv.app.jobs.idle();
    const dry = await ed.post('/site/redirects/import', { text: CSV, dry: true });
    assert.equal(dry.status, 200, dry.text);
    assert.deepEqual(dry.json.counts, { added: 2, changed: 0, same: 0, kept: 1, skipped: 2, chains: 0 });
    assert.deepEqual(dry.json.skipped.map((s) => [s.row, s.from]), [[4, '/blog/(.*)'], [5, '/gone/']]);
    assert.deepEqual(dry.json.kept.map((k) => [k.from, k.was, k.to]), [['/already/', '/blog/hello-world/', '/somewhere-else/']]);
    assert.ok(dry.json.dry && !dry.json.job && !dry.json.commit);
    assert.ok(readFile(fx, FILE).includes('/already/'));
    assert.notEqual(fx.git('rev-parse', 'HEAD').trim(), head, 'the add above made a commit; the dry run made none');
    assert.equal(fx.git('log', '-1', '--format=%s').trim(), 'Redirect /already/ to /blog/hello-world/');
    assert.ok(!readFile(fx, FILE).includes('/old-a/'));
    void was;
  });

  test('import, a WPGraphQL export with --from rankmath: REDIRECT_301 and the like are redirects, a 410 is left out as "gone"', async () => {
    const gql = ['id,sources,destination,type,status', '1,/gq-a/,/new-a/,REDIRECT_301,ACTIVE', '2,/gq-b/,/new-b/,REDIRECT_308,ACTIVE', '3,/gq-removed/,,CONTENT_DELETED_410,ACTIVE'].join('\n');
    const dry = await ed.post('/site/redirects/import', { text: gql, format: 'rankmath', dry: true });
    assert.equal(dry.status, 200, dry.text);
    assert.deepEqual(dry.json.counts, { added: 2, changed: 0, same: 0, kept: 0, skipped: 1, chains: 0 });
    assert.match(dry.json.skipped[0].why, /It is a 410 \(gone\)/);
    const lines = importLines({ added: [{ from: '/gq-a/', to: '/new-a/' }], changed: [], same: [], kept: [], skipped: [{ row: 4, from: '/gq-removed/', why: 'It is a 410 (gone)' }], chains: 0, loops: [], dry: true });
    assert.match(lines[1], /left out row 4 \(\/gq-removed\/\): It is a 410/);
  });

  test('import: the new ones are added as one commit by the person, audited; the address the site already redirects elsewhere keeps its place', async () => {
    const before = fx.git('rev-list', '--count', 'HEAD').trim();
    const r = await ed.post('/site/redirects/import', { text: CSV });
    assert.ok([200, 202].includes(r.status), r.text);
    await srv.app.jobs.idle();
    assert.equal(r.json.counts.added, 2);
    assert.equal(Number(fx.git('rev-list', '--count', 'HEAD').trim()), Number(before) + 1, 'one commit');
    assert.match(fx.git('log', '-1', '--format=%an|%s', '--', FILE).trim(), /\|Redirects: import 2 from a file$/);
    const rows = JSON.parse(readFile(fx, FILE)).redirects;
    assert.deepEqual(rows.find((x) => x.from === '/old-b/'), { from: '/old-b/', to: '/new-b/', status: 302 });
    assert.equal(rows.find((x) => x.from === '/already/').to, '/blog/hello-world/', 'kept');
    assert.equal(srv.app.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'redirects.import'").get().n, 1);
    const again = await ed.post('/site/redirects/import', { text: CSV });
    assert.deepEqual([again.json.counts.added, again.json.counts.same, again.json.commit], [0, 2, null], 'a second import changes nothing');
  });

  test('replace: the file’s new address is used for an address the site already redirects', async () => {
    const r = await ed.post('/site/redirects/import', { text: CSV, replace: true });
    assert.equal(r.json.counts.changed, 1);
    await srv.app.jobs.idle();
    assert.equal(JSON.parse(readFile(fx, FILE)).redirects.find((x) => x.from === '/already/').to, '/somewhere-else/');
  });

  test('the old-id list becomes /?p= rows, which the screen does not list but the file keeps; a bad file is refused in words', async () => {
    const ids = JSON.stringify({ ids: { p: { 12: '/blog/hello-world/' }, page_id: { 7: '/first/' } } });
    const r = await ed.post('/site/redirects/import', { text: ids });
    assert.equal(r.json.counts.added, 2, r.text);
    await srv.app.jobs.idle();
    const rows = JSON.parse(readFile(fx, FILE)).redirects;
    assert.ok(rows.some((x) => x.from === '/?p=12' && x.to === '/blog/hello-world/'));
    assert.ok(!(await list()).redirects.some((x) => x.from.includes('?')));
    const bad = await ed.post('/site/redirects/import', { text: 'a,b\n1,2' });
    assert.equal(bad.status, 422);
    assert.match(bad.json.message, /names no old-address column/);
    assert.equal((await ed.post('/site/redirects/import', { text: '' })).status, 422);
    const author = await as(srv, 'author', { authorSlug: 'alice' });
    assert.equal((await author.post('/site/redirects/import', { text: CSV })).status, 403);
  });

  test('the command’s words: counts, each left-out row with its number, chains and loops', () => {
    const lines = importLines({ dry: true, added: [1, 2], changed: [], same: [], kept: [{ from: '/k/', was: '/a/', to: '/b/' }], skipped: [{ row: 4, from: '/x/(.*)', why: 'It is a pattern.' }], chains: 1, loops: [['/l1/', '/l2/']] });
    assert.equal(lines[0], '2 redirects would be added, 0 already there, 1 kept as they were (the site redirects them elsewhere; --replace changes them), 1 left out.');
    assert.equal(lines[1], '  left out row 4 (/x/(.*)): It is a pattern.');
    assert.match(lines.join('\n'), /kept \/k\/: it goes to \/a\/, the file says \/b\//);
    assert.match(lines.join('\n'), /1 redirect is in a chain/);
    assert.match(lines.join('\n'), /a loop: \/l1\/ leads to \/l2\//);
  });
});
