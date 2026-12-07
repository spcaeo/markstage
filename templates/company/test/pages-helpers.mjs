// Shared by the pages area's tests: build the site if it is not built, read built pages, and serve dist/ on a free
// port of 127.0.0.1 so a browser test brings its own server (no dev server needs to be running).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const dist = path.join(root, 'dist');

export function build() {
  execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'pipe' });
}
export function ensureBuilt() {
  if (!fs.existsSync(path.join(dist, 'index.html'))) build();
}

/** Every built page: [{ url: '/about/', file, html }]. */
export function builtPages() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) {
        const rel = path.relative(dist, p).split(path.sep).join('/');
        const url = '/' + rel.replace(/(^|\/)index\.html$/, '$1');
        const html = fs.readFileSync(p, 'utf8');
        // an old address that only sends the visitor on (src/site/redirects.json) is not a page of the site
        if (/<meta http-equiv="refresh"/i.test(html)) continue;
        out.push({ url, file: rel, html });
      }
    }
  };
  walk(dist);
  return out;
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg' };
/** Serves dist/ ('/about/' -> dist/about/index.html). Resolves to { origin, close }. */
export function serveDist() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0].split('#')[0]);
    let file = path.join(dist, url);
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/html' });
      return res.end(fs.existsSync(path.join(dist, '404.html')) ? fs.readFileSync(path.join(dist, '404.html')) : 'not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })),
  );
}
