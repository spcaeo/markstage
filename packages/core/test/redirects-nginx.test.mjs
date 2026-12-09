// The nginx file the build writes (redirects-render.mjs nginxText) is loaded by a real nginx: `nginx -t` accepts it with
// the server-block lines docs/REDIRECTS.md gives, and requests get the rule's own status and address. nginx takes only
// a literal status in `return`, so a `return $variable ...` line would stop nginx from starting. Skipped without nginx.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { NGINX_SERVER_LINES, STATUSES, nginxText } from '../src/redirects.mjs';

const nginx = (() => {
  for (const p of ['/opt/homebrew/bin/nginx', '/usr/local/bin/nginx', '/usr/sbin/nginx', '/usr/bin/nginx']) if (fs.existsSync(p)) return p;
  return null;
})();
const RULES = [
  { from: '/old/', to: '/new/', status: 301 },
  { from: '/moved.html', to: 'https://other.example/x?a=1', status: 302 },
  { from: '/see/', to: '/other/', status: 303 },
  { from: '/temp/', to: '/t/', status: 307 },
  { from: '/perm/', to: '/p/', status: 308 },
  { from: '/?p=12', to: '/twelve/', status: 301 },
];

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

function confFor(dir, port) {
  fs.writeFileSync(path.join(dir, 'redirects.nginx'), nginxText(RULES));
  const conf = `daemon off;\npid ${dir}/nginx.pid;\nerror_log ${dir}/error.log;\nevents {}\nhttp {\n  access_log off;\n  client_body_temp_path ${dir}/tmp;\n  proxy_temp_path ${dir}/tmp;\n  fastcgi_temp_path ${dir}/tmp;\n  uwsgi_temp_path ${dir}/tmp;\n  scgi_temp_path ${dir}/tmp;\n  include ${dir}/redirects.nginx;\n  server {\n    listen 127.0.0.1:${port};\n    absolute_redirect off;\n${NGINX_SERVER_LINES.split('\n').map((l) => `    ${l}`).join('\n')}\n    location / { return 200 "page"; }\n  }\n}\n`;
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'nginx.conf'), conf);
  return path.join(dir, 'nginx.conf');
}

test('the server-block lines name every status a rule can have, each as a literal code', () => {
  for (const s of STATUSES) assert.ok(NGINX_SERVER_LINES.includes(`return ${s} $ms_redirect_${s};`), `status ${s}`);
  assert.doesNotMatch(NGINX_SERVER_LINES, /return \$/);
  const doc = fs.readFileSync(new URL('../../../docs/REDIRECTS.md', import.meta.url), 'utf8');
  assert.ok(doc.includes(NGINX_SERVER_LINES), 'docs/REDIRECTS.md shows the same lines');
});

test('nginx -t accepts the file with the documented lines, and each rule answers its own status and address', { skip: !nginx && 'nginx is not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-nginx-'));
  const port = await freePort();
  const conf = confFor(dir, port);
  execFileSync(nginx, ['-t', '-q', '-p', dir, '-c', conf], { stdio: 'pipe' });
  const proc = spawn(nginx, ['-p', dir, '-c', conf], { stdio: 'ignore' });
  try {
    const get = async (p) => {
      for (let i = 0; i < 50; i++) {
        try { const r = await fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual' }); return [r.status, r.headers.get('location')]; } catch { await new Promise((r) => setTimeout(r, 100)); }
      }
      throw new Error('nginx did not answer');
    };
    assert.deepEqual(await get('/old/'), [301, '/new/']);
    assert.deepEqual(await get('/old?utm=1'), [301, '/new/']);
    assert.deepEqual(await get('/moved.html'), [302, 'https://other.example/x?a=1']);
    assert.deepEqual(await get('/see/'), [303, '/other/']);
    assert.deepEqual(await get('/temp/'), [307, '/t/']);
    assert.deepEqual(await get('/perm/'), [308, '/p/']);
    assert.deepEqual(await get('/?p=12'), [301, '/twelve/']);
    assert.deepEqual(await get('/kept/'), [200, null]);
  } finally {
    proc.kill('SIGTERM');
    await new Promise((r) => proc.once('exit', r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
