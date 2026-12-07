// The site's own release line (src/release.mjs): the version from its package.json, the build number the commit count (the
// same on every machine, never down), MARKSTAGE_BUILD over it, the time in the owner's zone, a warning for a shallow clone.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { siteRelease } from '../src/release.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-release-')));
const clone = `${root}-clone`;
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], { encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_DATE: '2026-12-07T13:49:00Z', GIT_AUTHOR_DATE: '2026-12-07T13:49:00Z' } }).trim();
const commit = (n) => {
  fs.writeFileSync(path.join(root, 'f.txt'), String(n));
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', `commit ${n}`);
};

before(() => {
  git(root, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'site', version: '1.2.0' }));
  for (let n = 1; n <= 5; n++) commit(n);
});
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(clone, { recursive: true, force: true });
});

test('the line is the site’s version, its commit count and the commit’s time in the owner’s zone', () => {
  const r = siteRelease({ root, env: { MARKSTAGE_TIME_ZONE: 'America/Toronto' } });
  assert.equal(r.version, '1.2.0');
  assert.equal(r.build, 5);
  assert.equal(r.line, 'v1.2.0 · build 5 · Dec 7, 2026 8:49 AM EST');
  assert.equal(r.shallow, false);
  assert.match(r.commit, /^[0-9a-f]{12}$/);
});

test('the number only goes up with commits, and a summer time says EDT', () => {
  const before = siteRelease({ root, env: { MARKSTAGE_TIME_ZONE: 'America/Toronto' } }).build;
  commit(6);
  assert.equal(siteRelease({ root, env: { MARKSTAGE_TIME_ZONE: 'America/Toronto' } }).build, before + 1);
  assert.match(siteRelease({ root, env: { MARKSTAGE_TIME_ZONE: 'America/Toronto', MARKSTAGE_BUILT_AT: '2026-07-01T12:00:00Z' } }).line, /Jul 1, 2026 8:00 AM EDT$/);
});

test('MARKSTAGE_BUILD and MARKSTAGE_BUILT_AT win; a folder with no git has a line with no build', () => {
  const r = siteRelease({ root, env: { MARKSTAGE_BUILD: '1424', MARKSTAGE_TIME_ZONE: 'UTC', MARKSTAGE_BUILT_AT: '2026-12-07T13:49:00Z' } });
  assert.equal(r.line, 'v1.2.0 · build 1424 · Dec 7, 2026 1:49 PM UTC');
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-release-bare-'));
  try {
    fs.writeFileSync(path.join(bare, 'package.json'), JSON.stringify({ version: '0.3.0' }));
    assert.equal(siteRelease({ root: bare, env: {} }).line, 'v0.3.0');
  } finally {
    fs.rmSync(bare, { recursive: true, force: true });
  }
});

test('a shallow clone says its count is too small, once, unless the build number is given', () => {
  execFileSync('git', ['clone', '-q', '--depth', '2', `file://${root}`, clone]);
  const said = [];
  const r = siteRelease({ root: clone, env: {}, warn: (m) => said.push(m) });
  assert.equal(r.shallow, true);
  assert.equal(r.build, 2);
  assert.equal(said.length, 1);
  assert.match(said[0], /shallow clone.*MARKSTAGE_BUILD/);
  siteRelease({ root: clone, env: {}, warn: (m) => said.push(m) });
  assert.equal(said.length, 1, 'once');
  assert.equal(siteRelease({ root: clone, env: { MARKSTAGE_BUILD: '99' }, warn: (m) => said.push(m) }).shallow, false);
  assert.equal(siteRelease({ root: clone, env: { MARKSTAGE_BUILD: '99' } }).build, 99);
});

test('a site inside a larger repository has its own version and the repository’s build number and time', () => {
  const sub = path.join(root, 'sites', 'shop');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, 'package.json'), JSON.stringify({ name: 'shop', version: '2.0.1' }));
  const r = siteRelease({ root: sub, env: { MARKSTAGE_TIME_ZONE: 'America/Toronto' } });
  assert.equal(r.version, '2.0.1');
  assert.equal(r.build, Number(git(root, 'rev-list', '--count', 'HEAD')));
  assert.match(r.line, /^v2\.0\.1 · build \d+ · Dec 7, 2026 8:49 AM EST$/);
  fs.rmSync(sub, { recursive: true, force: true });
});
