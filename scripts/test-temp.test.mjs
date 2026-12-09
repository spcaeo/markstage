// Guard: a test that makes a temporary folder of its own (mkdtemp) also removes it, so test runs leave nothing behind
// in the system's temp folder. Fixtures made through the server's test helpers live in a per-process folder that the
// helpers remove (packages/server/test/helpers.mjs), so they need nothing here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';

test('every test file that makes a temporary folder also removes one', () => {
  const files = execFileSync('git', ['ls-files', 'packages/*/test/*.mjs', 'packages/*/test/*.ts', 'packages/*/e2e/*.mjs', 'scripts/*.test.mjs', 'scripts/**/*.test.mjs'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  // this file names mkdtemp only in its own words and pattern, so it skips itself
  const leaks = files.filter((f) => f !== 'scripts/test-temp.test.mjs').filter((f) => {
    const text = fs.readFileSync(f, 'utf8');
    // a folder made inside the helpers' own (TMP_ROOT, or a fixture's run) goes with it
    const own = text.split('\n').filter((l) => /mkdtemp/.test(l) && !/TMP_ROOT|\.run\b/.test(l));
    return own.length > 0 && !/\brmSync\(|\brm\(/.test(text);
  });
  assert.deepEqual(leaks, [], 'these make a temporary folder and never remove it');
});
