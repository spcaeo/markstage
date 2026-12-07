// Shared by test/editor*.test.mjs: a throwaway copy of the template (never the folder the test runs from), a build of
// it, and `astro dev` on a free port with the editor's API. Everything lives in the system's temporary folder.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = /(^|\/)(dist|dist-private|\.astro|\.astro-cache|\.markstage|node_modules|test)(\/|$)/;

/** The folder packages are found in: the template's own node_modules, else the one above it (a monorepo checkout). */
function modulesDir() {
  if (fs.existsSync(path.join(root, 'node_modules', 'astro'))) return path.join(root, 'node_modules');
  const pkg = createRequire(path.join(root, 'package.json')).resolve('astro/package.json');
  return path.resolve(path.dirname(pkg), '..');
}
const astroBin = () => path.join(modulesDir(), 'astro', 'bin', 'astro.mjs');

/** A free port on 127.0.0.1. */
export const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/** A copy of the template to work in. `edit(dir)` may change files before anything runs. */
export function copyTemplate(edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-editor-'));
  fs.cpSync(root, dir, { recursive: true, filter: (src) => !SKIP.test(path.relative(root, src).split(path.sep).join('/')) });
  fs.symlinkSync(modulesDir(), path.join(dir, 'node_modules'));
  edit?.(dir);
  const site = {
    dir,
    file: (p) => path.join(dir, p),
    read: (p) => fs.readFileSync(path.join(dir, p), 'utf8'),
    write: (p, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
      fs.writeFileSync(path.join(dir, p), text);
    },
    json: (p) => JSON.parse(site.read(p)),
    exists: (p) => fs.existsSync(path.join(dir, p)),
    /** Builds the site; returns the build's output, or throws with it. */
    build(env = {}) {
      fs.rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
      try {
        return execFileSync(process.execPath, [astroBin(), 'build'], { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } }).toString();
      } catch (err) {
        throw Object.assign(new Error(`The build failed:\n${err.stderr?.toString() || ''}${err.stdout?.toString() || ''}`), { output: `${err.stderr ?? ''}${err.stdout ?? ''}` });
      }
    },
    dist: (p) => fs.readFileSync(path.join(dir, 'dist', p), 'utf8'),
    distExists: (p) => fs.existsSync(path.join(dir, 'dist', p)),
    /** Every file under dist/ with its text (only text files). */
    distFiles() {
      const out = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else if (/\.(html|xml|txt|md|json|css|js|svg)$/.test(e.name)) out.push({ file: path.relative(path.join(dir, 'dist'), p), text: fs.readFileSync(p, 'utf8') });
        }
      };
      walk(path.join(dir, 'dist'));
      return out;
    },
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
  return site;
}

/** `astro dev` in the copy with the editor's API. Resolves to { origin, api, stop }; stop() ends it and its children. */
export async function startDev(dir) {
  const port = await freePort();
  const child = spawn(process.execPath, [astroBin(), 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    env: { ...process.env, MARKSTAGE_EDITOR: '1' },
    stdio: 'ignore',
    detached: true,
  });
  const origin = `http://127.0.0.1:${port}`;
  const stop = () => {
    // astro dev forks: end the whole group, then whatever still listens on the port
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {}
    try {
      for (const pid of execFileSync('lsof', ['-nP', '-tiTCP:' + port, '-sTCP:LISTEN']).toString().split(/\s+/).filter(Boolean)) process.kill(Number(pid), 'SIGTERM');
    } catch {}
  };
  try {
    const until = Date.now() + 60_000;
    for (;;) {
      try {
        if ((await fetch(`${origin}/markstage/api/collections`)).ok) break;
      } catch {}
      if (Date.now() > until) throw new Error('astro dev did not start in 60 seconds');
      await new Promise((r) => setTimeout(r, 400));
    }
  } catch (e) {
    stop();
    throw e;
  }
  const api = async (method, route, body) => {
    const res = await fetch(`${origin}/markstage/api/${route}`, {
      method,
      // the dev API answers a write only when it names its own host as the origin, as the editor page does
      headers: { origin, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };
  return { origin, api, stop };
}

/**
 * The schema files (src/lib/schema/*.ts) as real zod objects: the same files with `astro:content` read as `zod`, in a
 * folder of the copy, so a test can ask them what the build accepts. Resolves to the module namespaces by name.
 */
export async function loadSchemas(site) {
  const out = path.join(site.dir, '.schema-check');
  fs.mkdirSync(out, { recursive: true });
  const src = path.join(site.dir, 'src/lib/schema');
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.ts'))) {
    const text = fs
      .readFileSync(path.join(src, f), 'utf8')
      .replace(/from 'astro:content'/g, "from 'zod'")
      .replace(/from '(\.\/[\w-]+)'/g, "from '$1.ts'");
    fs.writeFileSync(path.join(out, f), text);
  }
  const mods = {};
  for (const name of ['sections', 'pages']) mods[name] = await import(pathToFileURL(path.join(out, `${name}.ts`)).href);
  return mods;
}
