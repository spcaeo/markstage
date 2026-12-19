// The site of packages/astro/test/fixtures/draft-site for the browser tests (panel-on-page, two-previews): a copy of it
// as a git repo, and the editor on a server whose preview runs its real `astro dev` in a clone, on another origin.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, TMP_ROOT } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { copySite } from '../../astro/test/draft-support.mjs';
import { LIBRARY_PORTS, PANEL_PAGE_PORTS } from './support.mjs';

const [PORT, PREVIEW_PORT] = PANEL_PAGE_PORTS;
const here = path.dirname(fileURLToPath(import.meta.url));
const MODULES = path.resolve(here, '../../../node_modules');
export const ASTRO = path.join(MODULES, 'astro/bin/astro.mjs');

/** A copy of the site, as a git repo, with its packages linked: in packages/astro, where `astro dev` finds the editor's
 *  own page (a package linked from outside the folder a site stands in has no page there). */
export function makeSite() {
  const { dir, remove } = copySite();
  fs.mkdirSync(path.join(dir, 'node_modules'));
  for (const p of ['astro', '@markstage']) fs.symlinkSync(path.join(MODULES, p), path.join(dir, 'node_modules', p));
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "name": "draft-site", "private": true, "type": "module" }\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.astro\ndist\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...a], { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'The site');
  return { dir, git, remove, read: (p) => fs.readFileSync(path.join(dir, p), 'utf8'), json: (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8')) };
}

/** The editor on a server; its preview runs the site's `astro dev` in a clone, on another origin. */
export async function onServer(name = 'panel') {
  const site = makeSite();
  const data = path.join(TMP_ROOT, `${name}-data`);
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ contentRoot: site.dir, commands: { build: ['true'], deploy: ['true'] } }));
  const editorDir = await buildEditor(path.join(TMP_ROOT, `${name}-editor`), {
    api: '/markstage/api/',
    siteName: 'Example',
    collections: [{ id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', hasUrl: true }],
    compat: null,
    canvas: { articleClass: '', bodyClass: '' },
  });
  fs.copyFileSync(path.resolve(here, '../../editor/dist/preview-agent.js'), path.join(editorDir, 'preview-agent.js'));
  const config = loadConfig({
    env: { MARKSTAGE_DATA_DIR: data, NODE_ENV: 'test' },
    overrides: {
      port: PORT,
      editorDir,
      preview: { origin: `http://127.0.0.1:${PREVIEW_PORT}`, port: PREVIEW_PORT, ports: [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)], command: [process.execPath, ASTRO, 'dev', '--host', '127.0.0.1', '--port', '{port}', '--ignore-lock'], env: { ASTRO_TELEMETRY_DISABLED: '1' } },
    },
  });
  const app = await createMarkstage(config, { codec: fakeCodec });
  await app.listen(PORT, '127.0.0.1');
  app.backup.stop();
  const owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: `t-${crypto.randomBytes(12).toString('base64url')}` });
  const base = `http://127.0.0.1:${PORT}`;
  const signIn = async (page) => {
    await page.goto(`${base}/markstage/`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForFunction(() => !document.querySelector('input[type="password"]'));
  };
  return { site, base, signIn, app, close: () => app.close() };
}
