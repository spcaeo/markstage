// Shared by the tests of the page drawn with unsaved changes: a throwaway copy of fixtures/draft-site inside this
// package (so it finds the repo's node_modules), and `astro dev` on it, started here and stopped by its own pid.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(PACKAGE, 'test/fixtures/draft-site');
// Astro by its code, not its command: the command refuses Node 22.13, the oldest Node Markstage runs on (build-site.mjs
// does the same), and these tests run there too. Run in the site's folder, inside this package, so it finds `astro`.
const DEV = "const { dev } = await import('astro'); await dev({ root: process.cwd(), server: { host: '127.0.0.1', port: Number(process.env.DEV_PORT) } });";

export function copySite() {
  const dir = fs.mkdtempSync(path.join(PACKAGE, '.test-build-draft-'));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return { dir, file: (p) => path.join(dir, p), read: (p) => fs.readFileSync(path.join(dir, p), 'utf8'), remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

export async function startDev(dir, env = {}) {
  const port = await freePort();
  const base = { ...process.env };
  for (const k of ['MARKSTAGE_PREVIEW', 'MARKSTAGE_EDITOR', 'MARKSTAGE_DRAW_KEY']) delete base[k];
  const child = spawn(process.execPath, ['--input-type=module', '-e', DEV], { cwd: dir, env: { ...base, ASTRO_TELEMETRY_DISABLED: '1', DEV_PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
  const stop = () =>
    new Promise((r) => {
      if (child.exitCode !== null || child.signalCode !== null) return r();
      const t = setTimeout(() => child.kill('SIGKILL'), 5000);
      child.once('exit', () => (clearTimeout(t), r()));
      child.kill('SIGTERM');
    });
  const origin = `http://127.0.0.1:${port}`;
  for (const end = Date.now() + 60_000; ; ) {
    try {
      if ((await fetch(`${origin}/`)).ok) break;
    } catch {
      /* not yet */
    }
    if (Date.now() > end || child.exitCode !== null) {
      await stop();
      throw new Error(`astro dev did not answer:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { origin, port, stop, log: () => log, page: async (p) => (await fetch(origin + p)).text() };
}

export const sha1 = (t) => crypto.createHash('sha1').update(t).digest('hex');
