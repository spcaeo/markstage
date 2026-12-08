// No tracked file is a symlink that points at an absolute path or out of the repository. Such a link names a folder on one
// person's machine (a leak), and merging it can replace a real folder on another (a commit once carried
// packages/editor/node_modules as a link to /Users/…/node_modules). A link that stays inside the repo is allowed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** The tracked symlinks: [{file, target}] (the staged state, so a link added but not yet committed is seen too). */
export function trackedSymlinks() {
  return git('ls-files', '-s')
    .split('\n')
    .filter((l) => l.startsWith('120000 '))
    .map((l) => {
      const [, sha, , ...rest] = l.split(/\s+/);
      const file = l.slice(l.indexOf('\t') + 1) || rest.join(' ');
      return { file, target: git('cat-file', 'blob', sha) };
    });
}

/** Why a link is not allowed, or null. */
export function badLink({ file, target }) {
  if (path.isAbsolute(target) || /^[A-Za-z]:[\\/]/.test(target)) return `${file} points at the absolute path ${target}`;
  const resolved = path.resolve(root, path.dirname(file), target);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return `${file} points out of the repository (${target})`;
  return null;
}

test('no tracked file is a symlink to an absolute path or to somewhere outside the repository', () => {
  const bad = trackedSymlinks().map(badLink).filter(Boolean);
  assert.deepEqual(bad, [], 'a link like that names a folder on one machine; use a .gitignore entry (node_modules, not node_modules/) and do not commit it');
});

test('the check itself: absolute and escaping links are refused, links inside the repo are not', () => {
  assert.match(badLink({ file: 'packages/editor/node_modules', target: '/Users/someone/Projects/markstage/packages/editor/node_modules' }), /absolute path/);
  assert.match(badLink({ file: 'a/b', target: '../../../outside' }), /out of the repository/);
  assert.match(badLink({ file: 'a', target: 'C:\\Users\\x' }), /absolute path/);
  assert.equal(badLink({ file: 'a/b', target: '../c/d' }), null);
  assert.equal(badLink({ file: 'a', target: 'b' }), null);
});

test('.gitignore ignores node_modules whether it is a folder or a link (no trailing slash)', () => {
  const out = git('check-ignore', '-v', '--no-index', 'packages/editor/node_modules');
  assert.match(out, /\bnode_modules\n?$/);
  assert.ok(!/node_modules\/\t/.test(out), out);
});
