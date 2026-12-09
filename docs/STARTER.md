# The starter site

A small Astro blog with Markstage already set up, to start a new site from. It lives in `examples/starter/`; a
script copies it to a folder of your own, ready to write in. Markstage is pre-release: a minor version may still
change how things work.

## Start a new site

You need **Node.js 22.13 or newer** and **git**; the starter's Astro 7.4 itself needs Node.js 22.23.4 or newer on
the 22 line (any Node 24 is fine). Three commands:

```sh
git clone https://github.com/spcaeo/markstage.git
node markstage/scripts/create-site.mjs my-blog
cd my-blog && npm run dev
```

Open **http://127.0.0.1:18237/markstage/** and write. The blog itself is at http://127.0.0.1:18237/. This is
`astro dev` with the editor in it: no sign-in, on 127.0.0.1 only. Saves go to the Markdown and MDX files in
`src/content/`, so `git diff` shows exactly what changed.

`create-site.mjs` copies the starter, packs this clone's Markstage packages into the new site's `vendor/`, runs
`npm install` and makes the first git commit. `--no-install` and `--no-git` skip those two steps. From inside the
clone, `npm run create-site -- ../my-blog` does the same.

**Why a clone, and `vendor/`?** By default the new site takes this clone's packages from tarballs in its own
`vendor/` folder (under 1 MB), so it installs on its own, on any machine and in the
Docker image, with no path back to the clone. There is no one-command `npm create` yet: the starter's files come
from the clone.

**From npm instead: `--npm`.** The packages are on npm from 0.12.0. Add `--npm`:

```sh
node markstage/scripts/create-site.mjs my-blog --npm
```

The site then takes `@markstage/astro` from npm at the clone's version (exactly that version: the four packages
move together), with no `vendor/` and no overrides, and updates like any npm package. `vendor/` stays the default
for now, because it also works for a clone between releases, where the version on npm is older than the code.
How the packages are
made and checked before a publish: [PUBLISHING.md](PUBLISHING.md) "npm".

**From a template instead: `--template <name>`.** The starter is a small blog. A template is a whole site: the
`company` template has landing pages built from sections, a blog in topics, calls to action, a booking dialog and a
copy of every page per country ([templates/README.md](../templates/README.md)).

```sh
node markstage/scripts/create-site.mjs my-site --template company
```

The new site takes everything of the template except what its `template.json` lists under `leaveOut`.

To try the starter without making a site, run it inside the clone: `npm install`, then `npm run dev -w
examples/starter`.

## What is in it

| Path | What |
| --- | --- |
| `src/content/posts/*.md` | Posts, in Markdown: three live and one draft |
| `src/content/guides/*.mdx` | Guides, in MDX: one, using the `Callout` component ([MDX.md](MDX.md)) |
| `src/content.config.ts` | The two content collections and their fields (`draft`, `publishAt` for Markstage's status) |
| `markstage.config.mjs` | What Markstage edits: the two collections, their settings fields, the media folder, the head kit ([HEAD-KIT.md](HEAD-KIT.md)), the editor's CSS and canvas, the dark theme and the "Edit this page" button ([CONFIG.md](CONFIG.md)) |
| `src/pages/` | The home page (posts and guides), a post page, a guide page and the 404 page |
| `src/layouts/Base.astro`, `src/styles/site.css` | The look: one column, light and dark, a system font for the frame and a serif for reading. The footer has "Read as: Human | Agent (Markdown)" and the "Built with Markstage" credit ([FOOTER.md](FOOTER.md)) |
| `src/lib/live.ts` | Which entries are built: not drafts, and not scheduled for later (`MARKSTAGE_BUILD_TIME`) |
| `src/components/Callout.astro` | A boxed note for guides; in the editor, a card whose type and title change in the side panel |
| `public/uploads/` | Pictures added in the editor (made on the first upload) |
| `vendor/` | Markstage's packages, in a site made by `create-site.mjs` |
| `test/starter.test.mjs` | `npm test`: the site builds (the draft left out), and in `astro dev` the editor and its API answer |

One collection holds one format, so the `.md` posts and the `.mdx` guides are two collections.

`markstage.config.mjs` is a plain object with no `import`: a Markstage server reads it when it starts, before the
site's packages may be installed. The type comment at its top still gives an editor's autocomplete.

## Make it yours

- The name: `src/layouts/Base.astro` (`SITE`), `src/pages/index.astro` and `siteName` in `markstage.config.mjs`.
- The address: `site` in `astro.config.mjs` (canonical links).
- The look: `src/styles/site.css`. The editor draws pages with the same file, so what writers see is the page.
- The footer: "Read as: Human | Agent (Markdown)" (a link to each page's Markdown copy) and "Built with Markstage"
  are on until you turn them off in **Site settings → Footer** (on a Markstage server), or set
  `"footer": {"builtWith": {"enabled": false}}` (or `readAs`) in `src/site/head.json`. Their words are changed there
  too ([FOOTER.md](FOOTER.md)).
- The content: delete the sample posts and guide, or keep them as notes. A new collection is a folder, a
  collection in `src/content.config.ts` and one in `markstage.config.mjs`.

## For a team: the Markstage server

`npm run dev` is one person on one machine. For sign-in, roles, history, scheduled posts and **Publish** (commit,
build, deploy), run the server image next to the site ([DOCKER.md](DOCKER.md)):

```sh
docker run -d --name markstage -p 127.0.0.1:18231:18231 \
  -v "$PWD/my-blog:/srv/content" -v markstage-modules:/srv/content/node_modules \
  -v markstage-data:/srv/data -v markstage-site:/srv/site \
  ghcr.io/spcaeo/markstage:latest
docker exec markstage markstage-server setup-code
```

Then open http://127.0.0.1:18231/markstage/#/setup. On first start the image installs the site's packages, builds
its editor and writes a config whose build is `npm run build`. The image is published with each release since 0.4.0;
to run your own changes, build it from the clone (`docker build -f deploy/Dockerfile -t markstage-server .`).

**"Edit this page".** With `MARKSTAGE_CMS_URL` set when the site is built (the image sets it to its own address),
every page gets a small inline script that shows an "Edit this page" link to people signed in to that server
([API-EDIT.md](API-EDIT.md)). Without it the build has no script at all.

## Updating Markstage in a site

Pull the clone (or check out a release tag), then:

```sh
node markstage/scripts/create-site.mjs --update my-blog
```

It packs the clone's packages into `my-blog/vendor/` again (the old tarballs removed) and runs `npm install`.
Commit `vendor/`, `package.json` and `package-lock.json`. With the image, keep the site's packages at the image's
version and delete the `node_modules` volume so the next start installs them.

A site made with `--npm` updates from npm instead: `npm install @markstage/astro@<version>` in the site (and
`@markstage/server` at the same version, if the site has it), then commit `package.json` and `package-lock.json`.

## How it is tested

- `npm test -w examples/starter` (CI, every push): the starter builds with its live posts and the MDX guide and
  without the draft; with an edit button every page gains exactly one inline script; and in `astro dev` the editor
  page answers at `/markstage/`, the API lists the four posts and the guide, and the MDX guide opens for editing.
- `npm run test:scripts` covers `create-site.mjs` (the copy, the tarballs, `--update`, `--npm`).
- CI's npm install test (`npm run test:npm-install`) makes a site from the starter with the packages from their npm
  tarballs, builds it, runs `astro dev` and the server, and saves a post in the editor ([PUBLISHING.md](PUBLISHING.md)
  "npm").
- CI's image job makes a real site with `create-site.mjs`, installed and committed, and runs the Docker image on it
  ([DOCKER.md](DOCKER.md), "How it is tested").
