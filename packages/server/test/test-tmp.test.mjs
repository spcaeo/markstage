// The test helpers' scratch space (helpers.mjs TMP_ROOT): one folder per test process, gone when the process exits,
// and a folder a killed process left behind swept by a later run. Without this, fixtures piled up to 29 GB.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const HELPERS = new URL('./helpers.mjs', import.meta.url).href;
const run = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `import { TMP_ROOT, makeFixture } from ${JSON.stringify(HELPERS)}; const fx = makeFixture({ checks: false }); console.log(JSON.stringify({ root: TMP_ROOT, run: fx.run, there: require('node:fs').existsSync(fx.run) }));`.replace("require('node:fs')", "(await import('node:fs')).default")], { env: { ...process.env, ...env }, encoding: 'utf8' }).trim().split('\n').pop());

test('a test process keeps its fixtures in a folder of its own, removed when it exits', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-test-tmp-'));
  try {
    const one = run({ MARKSTAGE_TEST_TMP: base });
    assert.ok(one.there, 'the fixture exists while the process runs');
    assert.ok(one.run.startsWith(one.root + path.sep));
    assert.equal(fs.existsSync(one.root), false, 'gone once the process exits');
    const kept = run({ MARKSTAGE_TEST_TMP: base, MARKSTAGE_KEEP_TEST_TMP: '1' });
    assert.ok(fs.existsSync(kept.run), 'MARKSTAGE_KEEP_TEST_TMP keeps it to look at');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a folder a killed run left behind is swept once it is old and its process is gone; a fresh one is kept', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-test-tmp-'));
  try {
    const old = path.join(base, 'run-1-old');
    const dead = path.join(base, 'p999999-dead');
    const fresh = path.join(base, 'p999998-fresh');
    for (const d of [old, dead, fresh]) fs.mkdirSync(d);
    const day = (Date.now() - 24 * 60 * 60 * 1000) / 1000;
    for (const d of [old, dead]) fs.utimesSync(d, day, day);
    run({ MARKSTAGE_TEST_TMP: base });
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(dead), false);
    assert.ok(fs.existsSync(fresh), 'a recent folder may belong to a run still going');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
