# The site's settings as a real page

Most sites keep what every page shares (the header button, the footer text, the words of a pop-up) in one settings file.
Without help, an editor changes those in a form, away from the page. `settings` in `markstage.config` opens that file
**on a real page of the site**, so the header, the footer and the pop-ups are edited where they stand, like the text of any
page.

## Turn it on

```js
export default {
  collections: [
    { id: 'settings', label: 'Settings', format: 'json', dir: 'src/content/settings' },
    // ...
  ],
  settings: {
    collection: 'settings',   // a JSON collection of the site
    entry: 'site',            // its entry: src/content/settings/site.json
    page: '/',                // a page that shows the parts (default '/')
    parts: { header: 'Header', footer: 'Footer', popups: 'Pop-ups' },
  },
};
```

- `parts` are top-level keys of the entry and the names a person sees. A list of keys (`['header', 'footer']`) works too:
  the names are made from the keys ("exitPopup" becomes "Exit popup").
- The parts are the allow-list. The editor takes a field from the page only when its path is inside one of them, and never
  `seo`, `codeInjection`, `draft`, `publishAt`, `protected`, `author`, `authors` or `_lock` (they have their own screens). A page
  that marks any other key of the entry (or a section) changes nothing. The entry's other keys are never touched.
- These are checked when the config is read, in plain words: the collection must exist and be JSON, `entry` a file name
  (lower-case letters, digits and `-`), `page` a path of the site (not a web address), each part a name without dots, none
  twice.

## What the editor shows

The entry opens at `#/p/<collection>/<entry>` (the **More** menu has "Edit header, footer, pop-ups" on every screen with an
entry) on `page`, drawn by the site in editor mode, like any page:

- The list on the left is the parts, **On every page**: Header, Footer, Pop-ups. There is nothing to add, move or delete; the
  parts are the config's.
- Text on the page inside a part is typed where it stands. A picture, a link or a list opens its fields in the side panel.
  Pick a part on the left and the panel shows that part's fields, from the entry's schema.
- A save sends only the changes made. The file keeps its formatting, as for any page.
- It works the same in `astro dev` and on a Markstage server. The server's preview shows the entry on `page`.

## What the site does

The site marks each field with the binders it already uses for sections (`bind` from `@markstage/astro/bind`), with the
path in the settings file:

```astro
---
import { bind } from '@markstage/astro/bind';
const { header } = settings; // src/content/settings/site.json
---
<header>
  <p class="note" {...bind('header.note')}>{header.note}</p>
  <a class="cta" href={header.cta.href} {...bind('header.cta', 'link')}>{header.cta.text}</a>
</header>
```

`bind` writes nothing outside editor mode, so the built site is the same as without Markstage. Field types come from the
collection's schema (docs/API-SCHEMA.md or Keystatic); without one they are read from the data in the file.

## A page only the editor needs

The settings page is built like any page of the site, so a production build writes it too: `/site-settings/` ends up on
the live site (as a `noindex` page, if the site marks it so), and in the sitemap, the Markdown copies and the search
index of any tool that reads the output folder. No visitor needs it. Mark it **editor-only** and a production build
leaves it out.

```js
export default {
  settings: { collection: 'settings', entry: 'site', page: '/site-settings/', parts: { header: 'Header' }, editorOnly: true },
  // other pages that only the editor needs: the page that shows an article's settings, a folder of tools
  editorOnly: ['/article-settings/', '/tools/*'],
};
```

- `settings.editorOnly: true` marks the settings page (`settings.page`). The home page cannot be one, so `page` needs its
  own path (`/site-settings/`) when you turn this on.
- `editorOnly` at the top level is a list of paths of the site. An exact path (`/article-settings/`) is one page; a path
  that ends in `/*` is the page and everything under it. Any way of writing a path works (`/a`, `/a/`, `/a/index.html`).
  The home page and `/*` are refused, in plain words, when the config is read.
- It works on pages Astro builds ahead of time (a static build). The pages are written by Astro as usual, then taken out
  of the output folder when Astro has finished writing them, **before** any other integration reads it. So the page is not
  in the Markdown copies, the OKF bundle, `llms.txt`, Markstage's `sitemap.xml` or a search index made from the folder,
  and it is never deployed. The folders it leaves empty go too, and the 404 page is never taken out. A sitemap integration
  that lists routes instead of files (such as `@astrojs/sitemap`) needs its own `filter` to skip the page.
- **Where the page still is.** `astro dev` never takes a page out. The Markstage preview is a dev server
  (`MARKSTAGE_PREVIEW=1`), so the editor's canvas shows the page on a server too, and the editor on `astro dev` shows it
  as before. **Where it is not:** a built copy of the site is a production build: the release preview, a preview of one
  draft and any `astro build` or `astro preview`. If a build should keep the editor-only pages (a copy of the whole site
  for the editor to look at), run it with `MARKSTAGE_KEEP_EDITOR_PAGES=1`. The live site's build never sets it.
- The link to the page in the site's own menus is the site's own business: link it only in editor mode (the same
  `bind` binders write nothing outside it), or a visitor would see a link to a page that is not there.
- `integrations: [markstage({ editorOnly: false })]` switches this off for one site without touching its config.

## What it does not do

- The header and footer are edited on the settings page, not on every other page. A page keeps its own sections; one
  editor session changes one entry.
- Roles and locks work as for any entry: a role that changes some fields only sees the rest greyed out.
- It replaces the common workaround of keeping the settings as fake "sections" of a settings page, locked by `locks`:
  the editor no longer shows part names as section types, and "Add section" cannot offer a part twice. A site that has
  such a file can move its parts to top-level keys and name them in `parts`.
