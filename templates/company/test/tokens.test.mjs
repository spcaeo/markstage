// The design check (markstage check tokens, docs/DESIGN-TOKENS.md) passes on the template: no colour typed into a component and
// every var() defined, so the colour pickers reach every part. The command is the one a site runs as `npm run check:tokens`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// the command Markstage's package installs (its bin/ is beside its src/)
const bin = path.join(path.dirname(createRequire(path.join(root, 'package.json')).resolve('@markstage/astro')), '../bin/markstage.mjs');

test('markstage check tokens finds nothing to fix in the template', () => {
  const out = execFileSync(process.execPath, [bin, 'check', 'tokens', '--root', root], { encoding: 'utf8' });
  assert.match(out, /files? checked against \d+ tokens in src\/styles\/tokens\.css: every colour and size comes from a token\./);
});
