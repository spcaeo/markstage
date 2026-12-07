// The template builds, and its first pages are there. Each area adds its own tests beside this one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { REGIONAL_DIRS, needSecondCopy } from './copies.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const page = (p) => fs.readFileSync(path.join(dist, p, 'index.html'), 'utf8');

before(() => {
  execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'pipe' });
});

test('the home page, a post under its topic and the topic hub are built', () => {
  assert.match(page(''), /<h1[^>]*>/);
  assert.match(page('guides/how-to-plan-a-rollout'), /<h1[^>]*>How to plan a rollout/);
  assert.match(page('guides'), /<h1[^>]*>Guides/);
});

test('every regional copy has the same pages under its prefix', { skip: needSecondCopy }, () => {
  // read the heading, not only that the file exists: a regional home page was once built as the "not found" page
  const h1 = (p) => page(p).match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1].replace(/<[^>]+>/g, '').trim();
  assert.ok(h1(''), 'the home page has a heading');
  for (const dir of REGIONAL_DIRS) {
    assert.equal(h1(dir), h1(''), `the home page of /${dir}/ is the home page`);
    assert.doesNotMatch(page(dir), /noindex/, 'and search engines may list it');
    assert.ok(fs.existsSync(path.join(dist, dir, 'guides/how-to-plan-a-rollout/index.html')), `the copy of a post under /${dir}/`);
  }
});
