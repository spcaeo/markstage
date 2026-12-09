// upload-pages-artifact leaves dotfiles out of the artifact since v4. The site folder keeps a dotfile (.nojekyll), so
// the upload step must say include-hidden-files: true, or the deployed pages lose it without any error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflows = path.join(root, '.github/workflows');

const dotfiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return dotfiles(p);
    return e.name.startsWith('.') && e.name !== '.DS_Store' ? [p] : [];
  });

for (const f of fs.readdirSync(workflows).filter((n) => /\.ya?ml$/.test(n))) {
  const yml = fs.readFileSync(path.join(workflows, f), 'utf8');
  for (const m of yml.matchAll(/- uses: actions\/upload-pages-artifact@[^\n]*\n((?:\s{8,}[^\n]*\n)*)/g)) {
    test(`${f}: the pages upload keeps the dotfiles of its folder`, () => {
      const dir = path.join(root, /path:\s*(\S+)/.exec(m[1])?.[1] ?? '.');
      const hidden = fs.existsSync(dir) ? dotfiles(dir) : [];
      if (hidden.length === 0) return;
      assert.match(m[1], /include-hidden-files:\s*true\b/, `${f}: ${hidden.length} dotfile(s) in ${dir} would be dropped`);
    });
  }
}

// deploy-pages in the same job as the upload can look for the artifact before it is listed and fail with "Fetching
// artifact metadata failed" (actions/deploy-pages#458; the site deploy failed so twice on 9 Dec 2026). The deploy
// runs in a job of its own that `needs` the one that uploads.
for (const f of fs.readdirSync(workflows).filter((n) => /\.ya?ml$/.test(n))) {
  const yml = fs.readFileSync(path.join(workflows, f), 'utf8');
  if (!/actions\/deploy-pages@/.test(yml)) continue;
  test(`${f}: the pages deploy runs in its own job, after the upload's job`, () => {
    const jobs = yml.slice(yml.search(/^jobs:\s*$/m)).split(/\n(?=  [\w-]+:\s*$)/m).slice(1);
    const deploy = jobs.filter((j) => /actions\/deploy-pages@/.test(j));
    assert.equal(deploy.length, 1, `${f}: one job deploys the pages`);
    assert.doesNotMatch(deploy[0], /actions\/upload-pages-artifact@/, `${f}: the upload and the deploy share a job`);
    const upload = jobs.find((j) => /actions\/upload-pages-artifact@/.test(j));
    const name = /^\s*([\w-]+):/.exec(upload ?? '')?.[1];
    assert.ok(name && new RegExp(`needs:\\s*\\[?[^\\n]*\\b${name}\\b`).test(deploy[0]), `${f}: the deploy job needs the upload's job`);
  });
}
