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

## What it does not do

- The header and footer are edited on the settings page, not on every other page. A page keeps its own sections; one
  editor session changes one entry.
- Roles and locks work as for any entry: a role that changes some fields only sees the rest greyed out.
- It replaces the common workaround of keeping the settings as fake "sections" of a settings page, locked by `locks`:
  the editor no longer shows part names as section types, and "Add section" cannot offer a part twice. A site that has
  such a file can move its parts to top-level keys and name them in `parts`.
