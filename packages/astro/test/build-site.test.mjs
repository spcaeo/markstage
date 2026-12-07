// Every test that builds a site goes through buildSite (build-site.mjs), so parallel builds never share
// <cwd>/.astro/.prerender. A direct `build` from astro in a test file fails here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

test('no test file calls Astro’s build directly; each uses buildSite', () => {
  const direct = fs.readdirSync(here)
    .filter((f) => f.endsWith('.test.mjs'))
    .filter((f) => /import\s*\{[^}]*\bbuild\b[^}]*\}\s*from\s*['"]astro['"]/.test(fs.readFileSync(path.join(here, f), 'utf8')));
  assert.deepEqual(direct, [], 'use buildSite(options) from ./build-site.mjs');
});
