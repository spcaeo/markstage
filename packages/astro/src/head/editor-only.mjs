// Editor-only pages (docs/SETTINGS-PAGE.md "A page only the editor needs"): after Astro has written the pages of a
// production build, the pages `editorOnly` in markstage.config names are taken out of the output folder, before any
// other integration or the head kit reads it. So the page is in no sitemap, no Markdown copy, no search index and is
// never deployed. `astro dev` and the Markstage preview (a dev server, MARKSTAGE_PREVIEW=1) never run this, so the
// page is there for the editor. Set MARKSTAGE_KEEP_EDITOR_PAGES=1 for a build that should keep them (a preview build
// of the whole site for the editor).
import fs from 'node:fs';
import path from 'node:path';
import { editorOnlyMatcher } from '@markstage/core/editor-only';
import { pagePathOf } from './pages.mjs';

async function* htmlFiles(dir) {
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.isFile() && /\.html$/i.test(e.name)) yield p;
  }
}

/** True when this build should keep the editor-only pages. */
export const keepsEditorPages = (env = process.env) => env.MARKSTAGE_KEEP_EDITOR_PAGES === '1';

/**
 * Removes the built pages of `paths` (the config's `editorOnly`) from `outDir`. Returns the site paths it removed, sorted.
 * A folder left empty is removed too; files that belong to the page's folder (pictures next to it) are not touched.
 */
export async function removeEditorOnly(outDir, paths) {
  if (!paths?.length) return [];
  outDir = path.resolve(outDir);
  const isOnly = editorOnlyMatcher(paths);
  const removed = [];
  for await (const file of htmlFiles(outDir)) {
    const rel = path.relative(outDir, file);
    const page = pagePathOf(rel);
    // the 404 page is never one, whatever the list says
    if (!isOnly(page) || page === '/404/') continue;
    await fs.promises.rm(file);
    removed.push(page);
    // the folders it leaves empty, up to the output folder
    for (let dir = path.dirname(file); dir !== outDir && dir.startsWith(outDir + path.sep) && !(await fs.promises.readdir(dir)).length; dir = path.dirname(dir)) await fs.promises.rmdir(dir);
  }
  return removed.sort();
}
