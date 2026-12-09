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
