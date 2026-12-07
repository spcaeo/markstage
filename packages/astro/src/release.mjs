// @markstage/astro/release: the site's own release line for its footer, "v1.2.0 · build 1424 · Dec 7, 2026 8:49 AM EST",
// the same on a developer's machine and on the server that builds the site (docs/RELEASES.md "A site's own release line").
//   - the version is the site's package.json `version`, bumped on purpose (0.0.0 when it has none)
//   - the build number is the count of commits on the checkout (`git rev-list --count HEAD`), which only goes up on the
//     main branch, so a build on another machine never makes it go down; MARKSTAGE_BUILD overrides it (a build with no
//     .git folder, or a shallow clone: the count there is too small, and `siteRelease` says so)
//   - the time is the build commit's (MARKSTAGE_BUILT_AT overrides it), shown in MARKSTAGE_TIME_ZONE (else TZ, else the
//     machine's), as EST or EDT
//   ---
//   import { release } from '@markstage/astro/release';
//   ---
//   <small class="release">{release.line}</small>
// It is Markstage's own footer line (core/src/release.mjs) applied to the site's repository.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { releaseInfo, releaseLine } from '@markstage/core/release';

export { releaseLine };

/** True when the checkout at `dir` is a shallow clone (its commit count is cut short). */
function isShallow(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'true';
  } catch {
    return false;
  }
}

/** The folder that holds the checkout's .git, from `dir` upwards (a site may sit inside a larger repository); `dir` when none. */
function checkoutOf(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return dir;
  }
}

/** The site's version: its package.json's `version`, else 0.0.0. */
function versionOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

let warned = false;

/**
 * {version, commit, build, builtAt, timeZone, line, shallow} for the site at `root` (the folder with its package.json and
 * .git; the project the process runs in by default). A shallow clone with no MARKSTAGE_BUILD warns once: its count is
 * smaller than on other machines, so the number would go down.
 */
export function siteRelease({ root = process.cwd(), env = process.env, warn = (m) => console.warn(m) } = {}) {
  const dir = path.resolve(root);
  const checkout = checkoutOf(dir);
  // the build number and time come from the checkout (the site's own repository, or the larger one it sits in); the version
  // is always the site's package.json's
  const info = releaseInfo({ dir: checkout, env });
  const version = versionOf(dir);
  const shallow = !/^\d+$/.test(env.MARKSTAGE_BUILD ?? '') && isShallow(checkout);
  if (shallow && !warned) {
    warned = true;
    warn('Markstage release line: this is a shallow clone, so the commit count (the build number) is too small and would go down. Clone the whole history (git fetch --unshallow) or set MARKSTAGE_BUILD.');
  }
  return { ...info, version, line: releaseLine({ version, build: info.build, builtAt: info.builtAt, timeZone: info.timeZone }), shallow };
}

/** The site's release, read once when the module loads (a build is one process). */
export const release = siteRelease();
