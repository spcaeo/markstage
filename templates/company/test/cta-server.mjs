// A helper for the call-to-action and motion tests: builds the site when it is out of date and serves the build on a
// free port of 127.0.0.1 (port 0), so the tests see what a visitor gets and two copies of the template can run their
// tests at once. Not a test itself (no .test.mjs name).
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The address the build is served at: set when `startSite()` has started, so read it inside a test or a hook. */
export let ORIGIN = '';
const astroBin = createRequire(import.meta.url).resolve('astro/package.json').replace(/package\.json$/, 'bin/astro.mjs');

function newest(dir) {
  let latest = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    latest = Math.max(latest, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return latest;
}

/** Builds when a source file is newer than the style guide page of the last build. */
export function ensureBuilt() {
  const marker = path.join(root, 'dist/styleguide/cta/index.html');
  const built = fs.existsSync(marker) ? fs.statSync(marker).mtimeMs : 0;
  const sources = Math.max(newest(path.join(root, 'src')), fs.statSync(path.join(root, 'astro.config.mjs')).mtimeMs, fs.statSync(path.join(root, 'markstage.config.mjs')).mtimeMs);
  if (sources > built) execFileSync(process.execPath, [astroBin, 'build'], { cwd: root, stdio: 'pipe' });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.xml': 'application/xml', '.txt': 'text/plain' };

/** The file of the build that answers `pathname`, as a static host would: a folder's index.html, else the 404 page. */
function fileFor(pathname) {
  const dist = path.join(root, 'dist');
  const clean = decodeURIComponent(pathname).replace(/\.\.+/g, '');
  for (const candidate of [path.join(dist, clean), path.join(dist, clean, 'index.html')]) {
    if (candidate.startsWith(dist) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { file: candidate, status: 200 };
  }
  return { file: path.join(dist, '404.html'), status: 404 };
}

/**
 * Serves the build on a free port of 127.0.0.1 from this process (no second process to leave behind) and returns a function
 * that stops it. `astro preview` is not used: it detaches itself, so a test cannot stop it by its process id.
 */
export async function startSite() {
  ensureBuilt();
  const server = http.createServer((req, res) => {
    const { file, status } = fileFor(new URL(req.url, 'http://127.0.0.1').pathname);
    res.writeHead(status, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  ORIGIN = `http://127.0.0.1:${server.address().port}`;
  return () => new Promise((done) => (server.closeAllConnections(), server.close(done)));
}

/** The settings the tests compare against (the booking address, the services). */
export function settings() {
  return JSON.parse(fs.readFileSync(path.join(root, 'src/content/settings/site.json'), 'utf8'));
}

/** Waits for the observers and transitions the page runs after a scroll. */
export const settle = (page, ms = 120) =>
  page.evaluate((wait) => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, wait)))), ms);

/** Scrolls so the top of `selector` sits `offset` px below the top of the window. */
export const scrollTo = async (page, selector, offset = 0) => {
  await page.evaluate(([sel, off]) => window.scrollTo(0, document.querySelector(sel).getBoundingClientRect().top + window.scrollY - off), [selector, offset]);
  await settle(page);
};
