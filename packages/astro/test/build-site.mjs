// Builds a test site with Astro so that parallel test files never share build files.
// When outDir is outside the working directory, Astro puts its prerender chunks in <cwd>/.astro/.prerender.
// node --test runs the test files at the same time, so two builds that share that folder delete each other's chunks
// (ERR_MODULE_NOT_FOUND on a chunk). Each build therefore runs from its own folder inside this package: inside it, so
// the chunks still find the repo's node_modules; its own, so no other build touches them. The folder is removed after.
// Each test file runs in its own process, so changing the working directory here touches no other file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'astro';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function buildSite(options) {
  const was = process.cwd();
  const own = fs.mkdtempSync(path.join(PACKAGE, '.test-build-'));
  process.chdir(own);
  try {
    await build(options);
  } finally {
    process.chdir(was);
    fs.rmSync(own, { recursive: true, force: true });
  }
}
