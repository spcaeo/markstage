# Releases and the footer line

Every editor screen ends with one small line, and the server reports the same one:

    v0.2.0 · build 256 · Nov 2, 2026 8:49 AM EST

| Part | Where it comes from | Changes when |
| --- | --- | --- |
| `v0.2.0` | the packages' `version` (all four packages share it) | `npm run release -- patch\|minor\|major` |
| `build 256` | the number of commits on the checkout (`git rev-list --count HEAD`), so it only goes up on main | every commit on main |
| `Nov 2, 2026 8:49 AM EST` | the time of that commit, in `MARKSTAGE_TIME_ZONE` (else `TZ`, else the machine's) | every commit |

`packages/core/src/release.mjs` computes it. The server uses it for `markstage-server version`, Your account and
`GET /markstage/api/release` (public: the line only, so a site's footer can show it; the parts and the exact commit once signed in). The editor build (`markstage build-editor`, and the
Astro integration in dev) stamps it into the bundle as `__MS_RELEASE__`, so the footer shows what the editor was
built from even before anyone signs in.

**Docker.** An image has no `.git`, so the build passes `MARKSTAGE_COMMIT`, `MARKSTAGE_BUILD` and `MARKSTAGE_BUILT_AT`
(the deploy's Makefile reads them from the pinned checkout) and the container sets `MARKSTAGE_TIME_ZONE`. The site's
smoke test fetches the editor's bundle and `/markstage/api/release` and fails when the two lines differ: a stale
editor build or a stale image is caught at once.

**Cutting a release.** On a clean `main`, after the whole test suite, and after `git push origin main` with the CI of that
commit green on GitHub. It runs on Linux, where a file watcher and a slower machine find what a Mac does not; a version
that fails there is used up, as a number that has gone up is never used again:

    npm run release -- minor        # or patch, major, or an exact 1.2.3
    git push origin main v0.3.0

The script bumps every package (and the `@markstage/*` ranges between them), refreshes `package-lock.json`, commits
"Release v0.3.0" and tags it. It also puts the roadmap's items on main (`shipped: next` in site-content/roadmap.md)
into the release, and turns the README's "Shipped since 0.2.0, on main:" into "Shipped in 0.3.0:". Sites move their `markstage.pin` to that commit as usual.

## A site's own release line

A site that wants the same line in its own footer, `v1.2.0 · build 1424 · Dec 7, 2026 8:49 AM EST`, gets it from
`@markstage/astro/release`, which applies the same function to the site's repository:

```astro
---
import { release } from '@markstage/astro/release';
---
<small class="release">{release.line}</small>
```

| Part | Where it comes from | Changes when |
| --- | --- | --- |
| `v1.2.0` | the site's own `package.json` `version` (`0.0.0` when it has none) | the developer bumps it, on purpose |
| `build 1424` | the number of commits on the checkout (`git rev-list --count HEAD`), or `MARKSTAGE_BUILD` | every commit on main |
| `Dec 7, 2026 8:49 AM EST` | the time of that commit (or `MARKSTAGE_BUILT_AT`), in `MARKSTAGE_TIME_ZONE` (else `TZ`, else the machine's), written EST or EDT | every commit |

The build number is the same on a developer's machine and on the server that builds the site, because both count the
commits of the same history, so it only goes up. A counter file kept on one machine does not have that property: when
the server builds, its counter starts again and the number goes down. A site inside a larger repository (a monorepo) has
its own version and the repository's number and time.

- **A shallow clone** has too few commits, so its count is smaller than on other machines. `siteRelease()` says so once and
  returns `shallow: true`. Clone the whole history (`git fetch --unshallow`) or set `MARKSTAGE_BUILD` in that build.
- **A build with no `.git` folder** (a Docker build) passes `MARKSTAGE_BUILD`, `MARKSTAGE_BUILT_AT` and
  `MARKSTAGE_TIME_ZONE`, as Markstage's own image does (see Docker above). Without them the line has the version alone.
- **Every upload gets a new number.** Bump the version, and let the commit count move on, in the commit that goes up, so the
  live footer always says which upload is running.

`siteRelease({root, env})` returns `{version, commit, build, builtAt, timeZone, line, shallow}` for another folder or for a
test; `release` is the one for the folder the build runs in, read once when the module loads.
