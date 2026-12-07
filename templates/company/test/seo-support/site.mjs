// The template built as it is (no extra entries), once per test file, for the tests that read dist/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readSite } from '../../src/lib/seo/scan.mjs';
import { root } from './fixture.mjs';

export const dist = path.join(root, 'dist');

/** Builds the site into dist/ and returns its pages, as scanned. The build itself runs the site's own checks. */
export function buildSite() {
  const astro = createRequire(path.join(root, 'package.json')).resolve('astro/package.json').replace(/package\.json$/, 'bin/astro.mjs');
  execFileSync(process.execPath, [astro, 'build'], { cwd: root, stdio: 'pipe' });
  return readSite(dist);
}

export const readDist = (p) => fs.readFileSync(path.join(dist, p), 'utf8');
export const distHas = (p) => fs.existsSync(path.join(dist, p));
