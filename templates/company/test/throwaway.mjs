// A throwaway copy of the whole template (its own layouts and components, unlike test/seo-support/fixture.mjs, which
// swaps in small layouts), with a few files changed, built once, so a test can prove what the demo content does not
// show: a start function that throws, a company whose name has "Center" in it, a site with one copy. It lives in the
// system's temporary folder and is deleted by `cleanup()`. Nothing is ever written into the template the test runs from.
// Not a test itself (no .test.mjs name).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = /(^|\/)(dist|dist-private|\.astro|\.astro-cache|\.markstage|node_modules|test)(\/|$)/;

/** The folder packages are found in: the template's own node_modules, else the one above it (a monorepo checkout). */
function modulesDir() {
  if (fs.existsSync(path.join(root, 'node_modules', 'astro'))) return path.join(root, 'node_modules');
  const pkg = createRequire(path.join(root, 'package.json')).resolve('astro/package.json');
  return path.resolve(path.dirname(pkg), '..');
}

/**
 * Copies the template, applies `change` (a function that gets the copy's folder and may rewrite files; or an object of
 * path -> text that is written as it is), builds it, and returns { dir, dist, read, cleanup }. Call cleanup() when the
 * test ends, pass or fail. `env` is added to the build's environment.
 */
export function buildCopy(change = {}, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-copy-'));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    fs.cpSync(root, dir, { recursive: true, filter: (src) => !SKIP.test(path.relative(root, src).split(path.sep).join('/')) });
    fs.symlinkSync(modulesDir(), path.join(dir, 'node_modules'));
    if (typeof change === 'function') change(dir);
    else {
      for (const [file, text] of Object.entries(change)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), text);
      }
    }
    execFileSync(process.execPath, [path.join(modulesDir(), 'astro', 'bin', 'astro.mjs'), 'build'], { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } });
  } catch (err) {
    cleanup();
    throw new Error(`The throwaway copy did not build:\n${err.stderr?.toString() || err.stdout?.toString() || err.message}`);
  }
  const dist = path.join(dir, 'dist');
  return { dir, dist, read: (p) => fs.readFileSync(path.join(dist, p), 'utf8'), cleanup };
}

/** Rewrites one file of a copy: `edit(text)` returns the new text. Fails loudly when the file is not there. */
export function editFile(dir, file, edit) {
  const full = path.join(dir, file);
  fs.writeFileSync(full, edit(fs.readFileSync(full, 'utf8')));
}
