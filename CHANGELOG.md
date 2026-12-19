# Changelog

What changed in each Markstage release, in plain words. The newest is first. Versions follow
[semantic versioning](https://semver.org); while Markstage is 0.x, a minor version may change how things work.
docs/RELEASES.md says how a release is made.

## 0.15.2 (19 December 2026)

The first release with everything listed under 0.15.0. 0.15.0 and 0.15.1 were never published: some of their tests
failed on Linux, and the causes were in the tests.

### Fixed

- A test of the page that follows the panel no longer deletes a picture while Astro's dev server runs. Astro answers with
  an error for every page once a picture that was used is gone, so the tests after it failed on a slow computer.
- A browser test tries again when the browser gives up opening a page because it is still leaving the one before.

## 0.15.1 (19 December 2026)

Never published; see 0.15.2.

### Fixed

- The tests of the page that follows the panel pass on Linux, and on Node 22.13. The cause was in the tests: they wrote
  a file twice within a few milliseconds, and the file watcher of Astro's dev server misses the second one there.
- The browser tests print why a test failed when they run on GitHub; the end of that text was cut off.

## 0.15.0 (19 December 2026)

### Added

- The page shows what you change in the panel before you save. A section's tone, layout, alignment or picture, its
  lists, a section added, moved or deleted, and undo and redo: about half a second after the change the page follows,
  and only the sections that changed are touched, so the page does not jump, reload or take the cursor away. Nothing is
  saved until you save. The drafts are checked as a save is, live in memory for one drawing, and only the person who
  made them gets the page back. A picture must be a picture file of the site and the page a plain address of it, the
  number of drawings and checks at once is limited, and a drawing leaves the preview somebody else has open as it was.
  Pictures may be named by an alias or from the site's folder, as in Astro; one that cannot be read is a grey box and the
  rest of the page is drawn. While a section you added, moved or deleted is on its way to the page, the page waits a
  moment before you can type on it again; words you are typing there are kept, in their own section.
  A site asks for it with one line in the route that draws its pages, `draftOf()` from
  `@markstage/astro/draft` (docs/CONFIG.md "Panel changes on the page before a save"); the company template has it, and
  a build is the same, byte for byte, with or without it. Without it, the page shows the changes after the save, as
  before. (#35)

### Fixed

- Two people with the preview open at once no longer make each other's page load again and again. A page is now drawn
  again only when what that person would see has changed.
- The server stops when it is told to, also while somebody has a preview page open.
- A click in an article's list of contents lands on its heading on a slow computer too. When the page grew more than a
  second after the click, the scroll stopped short of the heading.
- With two people previewing, a stylesheet saved to the site reaches both pages, and a page that fails shows its error
  only to the person who opened it, without the server's folders.
- An open preview page stops following the site when its person signs out, is turned off or gets another role.

## 0.14.0 (19 December 2026)

### Added

- Every kind of content with its own pages now has a place in the sidebar and on Home (#31). Before, only writing
  (Markdown) and the collection called "Pages" were listed, so a site with services, hire pages or a portfolio kept
  as data files had pages nobody could find. They now come under Content after Pages and Blog posts, each with its own
  name and number of entries. Data without pages (authors, menus, settings) stays out. A new setting in the site's
  config, `menu: false` on a collection, keeps one out of the sidebar; it still opens by its address and the search
  finds it (docs/CONFIG.md).
- The social card's picture is chosen like the cover image (#36). In an article's settings and in a page's "Search and
  sharing", the card image is no longer only a box for an address. It has the same picker as every picture field:
  Upload, Choose from library, then Replace, Crop and Remove. The address box stays below it as "Or an image URL".
  Someone whose role may not change that picture sees the picker greyed out, as with other pictures. In an article the
  open library has its own address, as it has for the cover image.

### Fixed

- The npm workflow waits for npm to show a new version. It looked the moment it had published, npm was not ready yet,
  and a publish that had worked was marked as failed.

## 0.13.2 (19 December 2026)

### Fixed

- Undo and redo work after you click the page in the pages editor (#33). Change a field in the side panel, click the
  page, press Ctrl+Z (⌘Z on a Mac), and the change is taken back, the same as the Undo arrow. Redo (⇧⌘Z or Ctrl+Y),
  the search (⌘K) and the guide (?) work there too. While you type in text on the page itself, the browser's own undo
  still has the key, so the earlier change in the panel stays.
- A save never writes a post's details twice (#32). A Markdown file that starts with a byte order mark (the hidden mark
  some Windows programs add), or with a blank line, or that has spaces after a `---`, or that ends right at the closing
  `---`, was listed by its file name, opened with its details as text, and got a second set of details on the next save.
  Such files now open with their title, date and description, and a save changes only what you changed, the file's
  Windows line ends included. Markstage reads every form Astro reads.
- A file whose details cannot be read (no closing `---`, a closing `...`, or TOML between `+++` lines) is refused with
  the reason, and stays as it was. Before, a save put new details above the old ones.
- Every part of Markstage that looks for a post's details now asks one reader, `@markstage/core/frontmatter`, and a test
  fails if another file looks for the `---` lines itself.
- The site import sends old addresses to the right new address when a collection's address depends on a field (#37).
  Say the posts live under their topic, and the topic comes from a WordPress custom field you mapped. The import used
  to work out each address before it had read that field, so `/audit-import-table/` went to `/blog/audit-import-table/`
  while the post was written at `/insights/audit-import-table/`, and the plan said nothing. Now the address comes from
  the entry as it will really be written: every mapped field, the id it gets, and what a new entry is given. The old
  address redirects, the `?p=` id links, and the links inside the texts all use it, and the plan and the run agree. The
  run sends each old address to the address the server reports for the written entry, and writes none for a post that
  did not come in or a picture that could not be fetched. A link to a post that is left out stays on the old address,
  with a note in the review list, and so does a post's old address that goes nowhere.
  When a post cannot be written during a run, or a picture cannot be fetched, the report now says in plain words that its
  old address was not sent on (#37); run the import again once the cause is gone and the missing redirects are added.

### Security

- `npm audit` lists five moderate warnings that all come from one package, `css-what`, which Astro brings in through
  `svgo`. No `@markstage/*` package depends on it or sends it anything; it goes away when Astro updates it.

## 0.13.1 (9 December 2026)

### Fixed

- The docs site deploys again. With the newer GitHub Pages actions of 0.13.0, uploading the pages and deploying them
  in one job failed with "Fetching artifact metadata failed" (the deploy looked for the upload before GitHub listed
  it). The workflow now builds and uploads in one job and deploys in a second that waits for it, as GitHub's own Pages
  workflows do, and a test fails if the two are put back in one job.

## 0.13.0 (9 December 2026)

### Added

- A "Built with Markstage" credit for the site's footer: `<BuiltWith />` from `@markstage/astro/BuiltWith.astro`, a
  link to the project page that opens in a new tab (never `nofollow`). It is on by default and in the starter's
  footer; the owner turns it off with one switch, and changes its words (per locale), in the new **Site settings →
  Footer**, kept in the head settings file as `footer` (docs/FOOTER.md). It takes the footer's own font and colour,
  with documented class names and custom properties for the site's theme tokens. The starter now has `head` in its
  config, so it also builds a Markdown copy of every page and llms.txt.
- "Read as: Human | Agent (Markdown)" for the site's footer: `<ReadAs />` from `@markstage/astro/ReadAs.astro` links
  to the page's Markdown copy (`type="text/markdown"`), so people and agents find it. On a page with no copy (marked
  noindex, the 404 page, a page left out) the Markdown choice is plain text that says why, and the build turns a link
  it could not back with a copy into that text, so the link never points at nothing. It is on by default and in the
  starter's footer; the owner turns it off and changes its words, per locale, in **Site settings → Footer**
  (`footer.readAs`). One labelled group, "Human" marked as the current choice, 24px tap targets, a visible focus ring
  and the same theme tokens as the credit. `markdownPathOf(Astro)` in `@markstage/astro/footer` gives the address for a
  site that draws its own (docs/FOOTER.md).

### Changed

- An RSS feed is on by default. A site with dated collections (a collection that names its date field, or has a date
  setting, and has a `url`) now gets `/rss.xml` of them, newest first, at most 50, titled with the site name, with its
  link in every page's head, without setting anything. In the head settings, `feeds` left out or `[]` means this
  automatic feed, `false` means no feed, and a list means exactly those feeds. **Site settings → Search & AI** has an
  "RSS feeds" switch and shows the automatic feed as a row to change. A site that builds its own feed (an RSS or Atom
  file at the top of the output) keeps it, and the automatic one is left out. The build log says plainly when a site
  with dated collections makes no feed. A WordPress import sends the old `/feed/` to the site's feed. To keep a site
  without a feed, set `"feeds": false` (docs/HEAD-KIT.md "Feeds").
- Dependency updates, 9 December 2026: 14 npm packages move to their newest minor or patch version (the editor's
  Tiptap 3.35.1 and CodeMirror, Playwright 1.65.2, sharp, `@astrojs/mdx` 8.1.6). The workflows that build the docs site
  and the Docker image use newer GitHub actions (`configure-pages` 6, `upload-pages-artifact` 5, `deploy-pages` 5,
  `docker/login-action` 4.8.0). The newer upload step leaves out files that start with a dot, so the workflow now asks
  for them (`site/.nojekyll`), and a test fails if it stops.
- From 0.13.0 the four packages are published to npm by the public repo's release workflow (npm trusted
  publishing, with provenance: the npm page links each version to the build that made it), not from a laptop.

## 0.12.0 (9 December 2026)

### Added

- The four packages are on npm: `@markstage/core`, `@markstage/editor`, `@markstage/astro` and
  `@markstage/server`. A site installs `@markstage/astro` (and `@markstage/server` for a team) with no clone, and
  `scripts/create-site.mjs --npm` makes a new site that takes them from npm (docs/STARTER.md).

### Fixed

- Test runs no longer leave their fixtures behind: each server test process keeps them in a folder of its own, removed
  when it exits, and a folder a killed run left is swept by a later one (29 GB had gathered in the system's temp
  folder). A guard test fails when a test makes a temporary folder and never removes it.

## 0.11.0 (9 December 2026)

### Added

- A JSON entry that is not made of sections (an author, a category) can have its own words and pictures edited: its
  collection's `settings` names top-level fields of the types text, textarea, image, switch and select
  (docs/CONFIG.md "Fields of a JSON entry"). They show in a **Details** panel above "Search and sharing", and a page
  that marks them (`bind('name')`, `data-ms-field="name"`) has them edited where they stand, as a section's fields
  are: text is typed on the page, a click on a picture opens its field with the usual picture tools. A save changes
  only that key in the file. A role that may not edit the entry cannot change them, and a picture's file must be a
  safe link whatever its key is called. When the folder is the author files' folder, the Authors screen and the page
  keep the same rules, and a save from an old copy on either one is refused as a conflict instead of losing an edit.

### Fixed

- When the author files' folder is also a collection, another author's email no longer reaches a person below editor
  through the entry, its source, download, old versions, a release or the MCP. The rule is the Authors screen's own
  (editors and above, and the author themselves, see it), and a save by someone who cannot see it keeps it in the file
  as it was instead of wiping it. It is also kept out of what an AI suggestion sends to the AI provider, and out of an
  autosave read back.
- An author whose posts still name them is no longer deleted, trashed or given a new id through the entry routes when
  the author folder is also a collection: the answer is the Authors screen's own (`409 author-has-posts`), and a new
  id is given on the Authors screen only, which also moves the posts and writes the slug in the file.
- The Authors screen's photo check uses the entry save's own link rule, so a script address hidden by spaces, tabs or
  character references (`java\tscript:`, `&#106;avascript:`, `JAVASCRIPT&colon;`) is refused there too.
- A JSON entry's declared fields: a long bio is no longer cut at 500 characters in Details. Each text field has its
  own limit (300 for text, 5,000 for a textarea, its `max`, or for author files the Authors screen's), shown as a
  count and never cut silently. The server checks what each declared field holds (text within its limit, a select one
  of its options, a switch true or false). Text and textarea fields hold plain text: "Use the <b> tag" stays words on
  the canvas, as on the page (a section's text keeps its markup, as the page draws it), and a page that calls a text field rich is not taken. The config refuses keys that
  overlap (`hero` and `hero.heading`), an image's `alt` or `clears` on a reserved key, the author slug key on the
  author folder, and says plainly that `__proto__` is not allowed as a key.
- The preview copies a site's `node_modules` that is a link (a monorepo's) as a folder of its own: it no longer
  re-links the packages inside the installed `node_modules` it points to.

## 0.10.0 (9 December 2026)

### Added

- Icon links as site paths: `"iconUrls": "relative"` in the `social` part of the head settings writes the favicon and
  the phone home-screen icon as `/favicon.svg` instead of a full address, so a preview or staging host serves its own
  icons. The default is as before. The canonical, `og:image` and the structured data stay absolute
  (docs/HEAD-KIT.md "Social").
- A type for one entry: the `schema` mapping takes `typeField: 'schemaType'`, the name of a field whose value is that
  entry's own type. One page of a JSON pages collection can be an Article while the rest stay WebPages. An Article
  chosen this way gets what a collection-wide Article gets (headline from the page, publisher, author,
  `mainEntityOfPage` as `{"@id": "<url>#webpage"}`, `og:type` `article`). Only types the mapping knows are taken; any
  other stops the build with the page's address and the list (docs/HEAD-KIT.md "Structured data from the fields").
- Pictures that load first: `images: { eager: N }` in markstage.config makes the first N pictures of a page, drawn with the
  new `Img` component (`@markstage/astro/Img.astro`), load early (`loading="eager"`, and the first also
  `fetchpriority="high"`); every other picture stays lazy. One picture can say `priority` (or `priority={false}`), and a
  site's own picture component can call `pictureAttrs()` from `@markstage/astro/img`. Add a yes/no key next to an image
  field's `src` and `alt` and it is a checkbox in the editor. `astro dev` and the build draw the same attributes, so the
  canvas matches the built page (docs/CONFIG.md "Pictures that load first").

- **The kind of page.** `<Head webPageType="ContactPage">` makes the page's own `#webpage` node a ContactPage (or
  AboutPage, CollectionPage, ItemPage, ProfilePage). A collection's `schema` with a page type, or one entry's
  `typeField`, now sets that same node, never a second page node beside it (docs/HEAD-KIT.md "The kind of page").
- Labels for a choice read from the site's Astro schema: `schema: { astro: true, labels: { spacing: { normal:
  'Normal', wide: 'Wide' } } }`, by the field's name. Without a label, the dropdown shows the value as words
  (`extra-wide` is "Extra wide") instead of the raw value (docs/API-SCHEMA.md "Labels for a choice").
- The site's Astro content config may import its schemas the way its own build does: without `.ts`, a folder's
  `index.ts`, a `.js` that is a `.ts` file, and the `@/` aliases of its `tsconfig.json`. A TypeScript `enum` for
  `z.nativeEnum` is read too.

### Fixed

- The nginx redirects file now loads. The suggested server-block line, `return $ms_redirect_code $ms_redirect_to;`, was
  refused by nginx ("invalid return code": the status must be written out), so nginx would not start or reload with it.
  The file now holds one map per status (`$ms_redirect_301`, `$ms_redirect_302` and so on), and docs/REDIRECTS.md gives
  five fixed lines, one `return` per status. A test loads the file into a real nginx and checks each rule's answer.
  Sites on nginx: replace the old line with the five new ones.

- A recursive Astro schema (a menu that holds menus, `z.lazy`) no longer stops the server from starting. It is read a
  few levels deep, and below that the editor takes the field kinds from the data.
- With `schema: { astro: true }`, a section's panel lists only the fields the section has, plus those the schema
  fills in or needs, instead of every field of the schema. An optional field the section does not have is left out.
- With `schema: { astro: true }`, a text that is several lines or HTML in the file stays a text area (or a rich box),
  instead of becoming a one-line box because the schema says only `z.string()`.

## 0.9.1 (9 December 2026)

### Fixed

- An article's structured data no longer holds a second WebPage. Its `mainEntityOfPage` was an inline WebPage at the
  page's address, beside the page's own `#webpage` node; it is now a reference to that node. A build test checks every
  page's graph: one node per `@id`, and every reference points at a node in it.

## 0.9.0 (8 December 2026)

### Added

- A form's file field can take zips and old Word and Excel files (`accept: ['zip', 'doc', 'xls', …]`; never by
  default), after their own security review (docs/API-INBOX.md "File upload"). A zip must be laid out plainly: the
  first entry at the start, entries back to back, each local header saying what the directory says (a Mac's sizes
  written after the data are read and checked), packed data ending exactly at its size, each file matching its CRC,
  then the directory and its end record to the end of the file; so no file can hide from the check between entries,
  inside another, or around the zip, where one unzipper would unpack it and another not. Only the extra fields that
  keep times and owners are taken (no second name, link or other sizes); a Mac's `__MACOSX/._name` only for a file the
  zip holds; names are also checked in their compatibility form (a full-width slash or `ＣＯＮ`) and folded as a disk
  folds them (`ſ` and `s` are one name). A Mac's metadata is read whole and holds only what a download or a copy
  leaves (where it came from, its quarantine, tags): an "open with", a type and creator or a resource fork is refused,
  and so is a file marked as a program that can run. Zips made by a Mac's Compress, the `zip` command, bsdtar and
  Python pass. Old PowerPoint files (`ppt`) are still planned.
- Lists sorted by a date of your choice: `listItems` takes `dateField`, the data key the date sort reads (`'pubDate'`).
  A collection whose `fields.date` maps to the day a page last changed, for the head's dates, can still list its
  articles by the day they were published. Without it the date sort reads `fields.date` as before (docs/SECTIONS.md).
- More path options for lists: `includePrefix: true` lists the page at `pathPrefix` itself (a hub) first, whatever the
  sort; `notUnder` leaves out a path and every page under it, `contains` keeps only paths that hold a piece of text,
  and `exclude` leaves out exact paths (docs/SECTIONS.md).
- One base line in a tokens file: `markstage check tokens` takes a trailing `/* markstage:base */` comment as "this line
  is a base token", so a theme with a single `:root` can keep a raw value inside a section of component tokens
  (docs/DESIGN-TOKENS.md).
- A service's audience as a ready node: `serviceNode`'s `audience` written as a schema.org node (an object with
  `@type`, such as a `BusinessAudience` with a `name`) is passed through as it is, and an `{ '@id' }` reference is kept
  too. The text form still writes an `Audience` with `audienceType` (docs/HEAD-KIT.md).

### Fixed

- `markstage check tokens` no longer calls a shadow token a colour. `--menu-shadow: var(--shadow-menu)` was flagged
  "not a semantic colour" because the shadow's value holds an `rgb()`. A `var()` chain now counts as a colour only
  while each step is one colour; a shadow or gradient that holds colours is not one. A primitive colour used inside a
  shadow is still flagged (docs/DESIGN-TOKENS.md).
- A Word file with hundreds of pictures that pack very well (plain BMP or EMF) was refused as "more text than
  Markstage reads": the looks at each part's first bytes now have their own budget, apart from the text read, and
  start smaller. 800 plain white pictures pass; thousands of packed parts are still looked at in a fraction of a second.

## 0.8.1 (8 December 2026)

0.8.0 with one fix, so its public checks pass. 0.8.0 itself was not published.

### Fixed

- Security: the Word-file check keeps its time linear on Node 22.13 too. A part of millions of plain tags no longer
  builds a record per tag (plain tags share one), and a tag with no name (`<>`) is refused: a 16 MB part of them took
  2.9 s on Node 22.13 and now takes a few milliseconds.

## 0.8.0 (8 December 2026)

### Fixed

- Security: the Word-file check reads every part of a `.docx` as Word does. A field mark written with a character
  reference (`&#98;egin`) is a field mark; a package whose main part is not `word/document.xml` (Word follows
  `_rels/.rels`, so its text came from a part Markstage never read) is refused, and Word parts in any folder are read;
  tracked-deleted instruction text counts, and so do the RD and DATABASE fields, which fetch other files. A form that
  takes files holds a plain or JSON post to the same 64 KB of text as any other form (only multipart may be bigger).
- Security: the Word-file check also refuses an altChunk (another document Word pours in when it opens the file), reads
  field marks only in Word's own namespace and as Word does in mc:AlternateContent (each Choice or Fallback sealed, so
  a field cannot be ended in a branch Word may skip), and reads every part that could be XML whatever its name
  (`word/header1.txt`, a name with no extension); pictures and fonts are recognized by their first bytes and not read.
- Security: namespaces in a Word part are read as Word reads them, scoped to the element that declares them: an
  ignorable namespace is ignored under any prefix, a field mark's type and a simple field's instruction count only in
  Word's namespace, and mc:AlternateContent is sealed like its branches. Parts must be UTF-8 or UTF-16 (a UTF-7 or UTF-32
  part, or one with a NUL, is refused), two entries may not share their bytes, and the look at a part's first bytes is
  counted against the file's budget. Word files saved from SharePoint or OneDrive, whose metadata re-binds the default
  namespace, are accepted again. A field's instruction must be plain text: an element inside one (which Word may remove
  or pick a branch of, so its word changes) is refused.
- Security: a Word file (`.docx`) sent to a form's file field is refused when a field sits inside another field's
  instruction (a DDEAUTO built from a nested QUOTE field's result was taken) or fetches from another address when the
  document is opened (`INCLUDEPICTURE`, `INCLUDETEXT`, `INCLUDE`, `LINK`, `IMPORT`; a picture from a `\\server` share
  was taken). A field's name is read as Word reads it, so `INCLUDEPICTURE"http://…"` counts too.
- Security: a link in Markdown or in a rich text box whose scheme is split by a tab or a line break
  (`java&#9;script:`) is refused as the script address a browser reads it as; the converter writes an internal address
  whose path starts with `//` or `\` (`https://site//elsewhere.example/x`) as one path of the site, never as another
  site; the page agent's check for HTML in a value no longer slows down on `<a<a<a…`.
- Google Ads asks a page's policy for the addresses Google's CSP guide lists for a conversion (frames only from
  `www.googletagmanager.com`; the two doubleclick frame addresses are gone), and docs/HEAD-KIT.md says that
  `www.google.com` in `script-src` weakens the policy.
- Security: cleaning a form's posted text is linear in its length. A value with a long run of spaces (in the honeypot,
  or any field, before its length is checked) used to take time that grew with the square of the run: a 60 KB post
  held the server for about 10 seconds, and a longer one on a form that takes files much longer. Any visitor could
  send it, on any form. A long run of combining marks (accents stacked on one letter, which no real text has) is cut to
  30 before the text is normalized, for the same reason.
- Reading a page with many `<script>` tags took longer and longer (a page of 40,000 took 8 seconds, now 20 ms); a
  class with `*` in a rule is matched in one pass; the JSON-LD check no longer scans to the end of the page for each
  `<script` that has no `>`.
- A converted page with many components took time that grew with the square of their number (each one was put in place
  by splitting the whole text again): 48,000 blocks took 18 seconds, now under one. The pieces are put in place in one
  pass.

### Added

- Editor-only pages: a page named in `editorOnly` in `markstage.config` (or the settings page, with
  `settings.editorOnly: true`) is built for `astro dev`, the editor and the Markstage preview, and left out of a
  production build: it is taken out of the output folder before the head kit and any other integration read it, so it
  is in no sitemap, Markdown copy or `llms.txt` and is never deployed (docs/SETTINGS-PAGE.md "A page only the editor
  needs"). `MARKSTAGE_KEEP_EDITOR_PAGES=1` keeps them in a build.
- A breadcrumb trail for pages that show no crumbs: a collection's `breadcrumbs` setting builds the `BreadcrumbList`
  from the page's own `breadcrumbs` field, else from its path and its parent pages (Home, each parent page that exists,
  the page). The order is the `trail` prop of `<Head>`, then the field, then the rule (docs/HEAD-KIT.md "Breadcrumbs
  without visible crumbs").
- FAQPage from MDX: a collection (`format: 'mdx'`) can name the components that hold its FAQ items, for example
  `faq: { component: 'Faq', items: 'items', question: 'q', answer: 'a' }`. `<Head>` reads their `items={[...]}` from
  the entry's MDX at build time and writes one `FAQPage`; an answer in Markdown becomes plain text, and
  `structuredData={false}` on a component leaves it out (docs/HEAD-KIT.md "Structured data from the fields").
- Leave a part of a page out of the Markdown copy: an element with `data-md-skip` (and everything in it) is left out of
  the `.md` copy, the OKF bundle and `llms-full.txt` (docs/HEAD-KIT.md "Leaving a part of a page out of the copy"). An
  `<aside>` inside `<main>` still stays by default, because a callout is often one.

- Converter rules take real selectors (docs/IMPORT.md "Rules reference"): `.wp-block-button a` (inside),
  `.row > .col` (directly inside), several classes (`.a.b`), attributes (`[href]`, `[rel~=x]`, `[href^=https]`,
  `[href$=".pdf"]`, `[href*=x]`), `:first-child` and `:last-child`, in `select`, `exclude` and `question`. A rule can also
  match by selector (`"match": {"selector": "section.cards > table"}`), so an element with no class can be a
  component. A selector this file does not take is refused with the part named.

- Converter rules can compute props (docs/IMPORT.md "Computed props"): `slug` (the id a heading's text gives, as the
  site's headings get it), `counter` (a number counting per list, per rule or per page) and `toc` (the page's
  headings with their ids, for a table-of-contents component, nested if wanted). `@markstage/core/headings` gives
  the ids with github-slugger, the package Astro itself uses, so `#id` links match.

- Converter rules can look inside the old block (docs/IMPORT.md "Variants"): `when` on a rule (`has`, `lacks`, `class`,
  `text` starts with / ends with / contains / equals, `attr`, `count`; a list is "any one"), `variants` of a rule that
  change its component or add props, and a `pick` prop that takes a value from what is inside (`with-picture`,
  `outline`). Words are compared as they are: no regular expression is read from a rules file.

- Converter rules can put converted blocks in a prop (docs/IMPORT.md "Nested components in props"): the source `blocks`
  gives the old block's inside as a list of items, each a component another rule makes (`{component, props}`) or the
  Markdown between (`{markdown}`), in the order they stood, for example the tick marks and logos in the cells of a
  comparison table. The list is written as data, never code.

- Link rules for the converter (docs/IMPORT.md "Link rules"): `links` in a rules file says, for internal links (by the
  site's origins) and external ones, whether tracking query strings (`utm_*`, `gclid`, …) are taken off, the `target` and
  `rel` to set, keep or drop, and whether an old internal address is written as its new path (the redirects store or
  the importer's moved-address map) and as a site path.

- The converter on its own, for a site's migration script: `convertHtml` and `pictureStore` from
  `@markstage/server/convert` (docs/IMPORT.md "The converter on its own"). Pictures get the server import's handling
  when asked (docs/IMPORT.md "Pictures in the converter"): fetched through the same SSRF guard and size limits, kept in
  the site's media folder (in the old upload folder with `keepPaths`), one file for the same bytes, and width and height
  from the file or the old `<img>` in picture props and HTML sections.

- Rich text in an MDX component's setting: a site names, in `components` in `markstage.config`, which settings of a
  component hold Markdown (`Faq: { rich: ['items.a'] }`, `Note: { rich: ['body'] }`). The side panel then shows each of
  them as a small rich-text box (bold, italic, a link, bulleted and numbered lists) instead of a plain box, also for a
  field of every row of a list, and writes what is typed back as one Markdown string, as data only, in the quote style
  the file already uses (the git diff is that one line). A line break is written as `\n` in a list, `&#10;` in a tag.
  A value with a table, a picture or raw HTML stays a plain Markdown box (docs/MDX.md "Rich text in a setting").

- A built-in list section (docs/SECTIONS.md): `listItems(query)` from `@markstage/astro/lists` gives the pages a query
  picks (by collection, page type, path, author, group, tag or any data key; newest first or by a field; a limit), read
  from the content files at build time, so a new article is in every list it belongs to without editing the list.
  Drafts, protected entries and entries scheduled for later are never listed. `List.astro` is a plain default (cards,
  or links for an HTML sitemap) with tag chips and "Load more" that work with a small script and no client framework;
  a site keeps its own card markup if it likes. With `lists: {kinds: ['list']}` in `markstage.config`, a list
  section's filter fields in the side panel are dropdowns of the real collections, authors, groups and tags.
- A built-in prose section (docs/SECTIONS.md "The prose section"): `Prose.astro` draws a heading and a long text kept as
  Markdown or HTML. An editor types the text on the page itself; a Markdown text is written back as Markdown, and the
  paragraphs nobody touched keep their bytes.
- A form's text field can ask for a named check (`check: 'letters' | 'name' | 'digits' | 'alphanumeric' | 'code'`) and
  `noDigits: true`, with its own words for the visitor (`error`). A pattern of the site's own is refused at start,
  because one crafted value could hold the server up; the named checks take time in step with the value (docs/CONFIG.md
  "Forms").
- Organization settings (Search & AI → Organization): the places served are written as places (a two-letter code as a
  `Country`, a name as a `Place`) instead of bare text; a contact point can have a page (`url`, such as the contact form),
  and may have only that; the organization's own address can have its phone (**Phone at this address**), written inside
  the `PostalAddress` (docs/HEAD-KIT.md "Organization").
- Google Ads in Site settings → Tracking: the Ads ID (`AW-…`), and a conversion's label and the pages it counts on
  (a thank-you page). The one tracking loader configures the tag on every page and sends the conversion on those
  pages only; previews never track (docs/HEAD-KIT.md "A Google Ads conversion").
- `serviceNode` (`@markstage/astro/seo/data`) takes `alternateName`, `audience` (who the service is for), a price range
  (`lowPrice`, `highPrice`, `priceCurrency`, `offerCount`, written as an `AggregateOffer`) and `availableChannel` (a
  `ServiceChannel`: the booking page, a phone or an email); `aggregateOfferNode`, `audienceNode` and `channelNode` are
  there too (docs/HEAD-KIT.md "Services and offers").
- `check tokens`: a `/* markstage:base-block */` comment marks one block of a tokens file as base tokens inside a
  component-tokens section (a theme's dark colours after the component tokens), so its raw colours are no longer reported;
  the section goes on after the block. Files without it are checked as before (docs/DESIGN-TOKENS.md).

### Planned

- Zips and old Word, Excel and PowerPoint files in a form's file field come in a later release, after their own security
  review. Until then a form that names `zip`, `doc`, `xls` or `ppt` is refused when the site starts, with those words.

## 0.7.1 (8 December 2026)

0.7.0 with two test fixes, so its public checks pass. 0.7.0 itself was not published.

### Fixed

- A forms test read node:sqlite's `isTransaction`, which Node 22.13 (the oldest Node Markstage runs on) does not have:
  it now asks the server's own transaction helper. Markstage itself never used it.
- The symlink guard's test sample is a neutral path, so the public copy carries no machine's folder name.

## 0.7.0 (8 December 2026)

### Fixed

- `markstage check tokens` now checks the component tokens inside the tokens file itself (docs/DESIGN-TOKENS.md "Component
  tokens in the tokens file"): name them with `componentTokens: ['--card-']`, or put them under a
  `markstage:component-tokens` comment, and a raw colour or a primitive in one is flagged. Base tokens may still hold raw
  values.
- `markstage check tokens`: the semantic-colour rule follows `var()` chains (`--tech-bg: var(--tone-grey)` where
  `--tone-grey` is `var(--color-surface-grey)` is fine now), with a depth limit of 8 steps and loop detection.

- `markstage-server redirects import --from rankmath` no longer skips every row of a CSV taken from WPGraphQL: a type of
  `REDIRECT_301`, `REDIRECT_302`, `REDIRECT_307` or `REDIRECT_308` is a redirect (the status is read by the number in the
  cell). A 410 or a 451 is named in the report as a page that is gone, with its row, not as "not a redirect". The sources
  of a WPGraphQL row may be a JSON list. docs/REDIRECTS.md lists the accepted formats, with a sample header line each, and
  every column name.

- `astro dev` no longer fills the browser console with 404s for calls the editor makes: `GET ai` answers that
  suggestions are off (they are written by the Markstage server), and `GET collections/:c/schema` answers `{entry: null}`
  for a collection with no field schema, in dev and on the server (it was a 404 `no-schema`). Every other call that only the
  server answers is no longer sent in dev: the list of which route is answered where is `@markstage/core/dev-routes`
  (docs/API.md "Conventions"), and a test reads every call the editor makes and fails for one that is in no line of it.

- Dates with no time zone (`2026-10-19T21:50:29`) are read the same on every machine. They used to follow the zone of
  the machine that built the site, so a laptop in India and a server in UTC wrote different `article:published_time`
  and `dateModified`. Now they are read in `MARKSTAGE_TIME_ZONE` when it is set, else UTC, in the head tags, the
  structured data, the feeds and the sitemap's `lastmod` (one shared reader, `@markstage/core/dates`).
- Text in structured data taken from HTML is plain: an FAQ answer written as `Fish&nbsp;&amp;&nbsp;chips` is now
  "Fish & chips" in the FAQPage, not the entities. One helper (`htmlText`, `@markstage/core/html-text`) decodes named
  and numeric entities, turns no-break and other odd spaces into normal ones and collapses white space, for the FAQ, a
  video's title and description, breadcrumb names and the page's and a collection's `schema` text.

- The redirects import reads a CSV built from WPGraphQL's Rank Math fields as such a file really is: `sources` as
  `COMPARISON:pattern` parts joined by ` ; ` (`EXACT:old-page/ ; EXACT:older-page/`), each exact one a redirect and each
  pattern named; the docs no longer present it as a file Rank Math or WPGraphQL writes itself.
- `markstage check tokens` names a custom property declared twice in one block (rule `duplicate`), in a component or
  the tokens file: the later value silently wins, so a section tuned against the first one moves. An override in another
  rule or in `@media` is not flagged. The check also reads big files in one pass now (its line numbers were counted from
  the start of the file for every declaration, which grew with the square of the file).

- SVG pictures, from the last security review before release: a width or height of a digit and a long run of spaces no
  longer takes seconds to read; the picture's own `<svg>` keeps only painting styles (no size, `transform`, `translate`, `scale`,
  negative margin or animation, no `transform` attribute, and on the outer one only an allow-list of attributes: no `overflow` or `filter`), so put inline in a page it
  cannot cover it; its `<style>` rules are scoped by an id the server makes, never the file's own (an `id="main"` could
  reach the page's `<main>`); and its `@keyframes` get that id in front of their names, so they cannot replace the page's.
- The DDE check of Word files reads a tag to its real end (a `>` inside a quoted value, as in `"/k calc > nul"`, no longer
  ends it), a simple field inside another field no longer hides the instruction gathered before it, a quote
  inside a comment hides nothing, a value is never searched for attribute names, every prefix's `instr` is read, each nested
  field has its own instruction, and a part with a DOCTYPE or another `<!` declaration is refused.

### Changed

- Two nodes with the same `@id` in a page's structured data are now merged by one safe rule (docs/HEAD-KIT.md "When the
  site also writes the Organization itself"). A site's own `jsonLd` node for the Organization no longer loses its richer
  contact points to the single support contact Markstage makes from `phone` and `email`: the site's own list is used
  whole, objects merge part by part, and lists of plain values are joined. Before, the first node won and the later one
  only filled gaps.

### Added

- Forms: the human check also takes Google reCAPTCHA v3 and hCaptcha, not only Cloudflare Turnstile
  (`human.kind: 'recaptcha-v3'` with `minScore`, default 0.5, or `'hcaptcha'`). The secret stays in the server's
  environment (`RECAPTCHA_SECRET`, `HCAPTCHA_SECRET`) and goes only to the vendor's own address. The check fails shut: a missing or test secret, a vendor outage or one of our own faults lets the message
  through, marked (and shown in Site health); every other answer is a bot. `humanCheckSources(kind)` in
  `@markstage/core/csp` gives the page's policy the exact origins each widget needs. The threat list is in
  docs/API-INBOX.md "The human check".
- Forms: a visitor can attach a file (`type: 'file'`, with `accept` and `maxBytes`), for example a project brief on a
  contact form. The kind is read from the file's bytes, never its name (PDF, Word, Excel, PowerPoint, PNG, JPEG, WebP,
  GIF or plain text; never SVG, HTML, scripts, programs or Office files with macros). It is kept in the data folder
  (not the site's repo), listed in the Inbox and the team mail, downloaded only as a download by editors, backed up,
  and deleted with its message (`keepDays`). Limits: size per field, a body limit per form (the front server's body
  limit can be raised for `/markstage/forms/` only), uploads in flight, a stalled upload cut off, uploads per address
  an hour, a day's file space per form (one address or network may use a quarter; past it, or on a nearly full disk, the message is kept without its file and the visitor is told), and files removed after `fileKeepDays` (90). Files are not scanned for viruses. The threat list is in docs/API-INBOX.md
  "File upload".
- SVG pictures (logos and icons) can be uploaded: Upload, a release's pictures, a zip, the importers, an AI agent's
  `add_image`, Library packs and `media index` take an SVG after a strict allow-list clean (`media/svg.mjs`). Scripts,
  event handlers, `foreignObject`, animation, links and every outside address are removed, the file is rewritten from
  what was understood (a DOCTYPE with entities or a file that is not well-formed XML is refused), and the answer, the
  Images & files screen and the agent's answer say what was removed. A `<style>` is kept only behind the picture's own id, so an SVG put inline in a page cannot restyle the page. The CMS serves an SVG with `nosniff` and a
  sandbox policy, and the nginx recipes do the same for `*.svg` on the site. `media.svg: false` keeps the old refusal;
  `media index` lists a clean SVG, leaves a dirty one out with why, or cleans it in place with `cleanSvg` / `--clean-svg`.
  The threat list is in docs/SECURITY.md "SVG pictures".

- Forms: phone numbers with a country. `type: 'tel'` with `format: 'e164'` takes the international form, checks the country
  calling code, and keeps the number as `+14165550100`; an optional `countryField` keeps the country (two letters) beside it,
  checked against the code, or read from it when only one country has that code. The flag picker stays the site's own code.

- Forms: one form with variants. `variantBy` names a field and `variants` says, for each value of it, which fields are
  required and which lengths are asked (`variants: { footer: { required: ['name', 'email'] }, quote: { required: [...],
  min: { comment: 14 } } }`), so a footer form, a quote popup and an exit popup can share one form id (one Inbox stream,
  one set of limits) and each is still checked on the server for what it actually asks. A shape the form does not have
  is refused, naming the choices.

- Forms: a small browser script, `@markstage/astro/forms` (`initForms()`), does what every site wrote for itself: fills the
  time the form appeared, where the visitor came from and the UTM tags, keeps a honeypot out of reach, checks the fields in
  the site's own words with accessible messages (`aria-invalid`, `aria-describedby`, a polite live region, focus on the first
  problem), posts the form (multipart when a file is chosen) and shows the server's answer in place, or goes on to the
  thank-you page. `beforeSend` plugs in a bot-check token or a phone picker. The company template's contact form uses it.
- `markstage check tokens`: `sizes` can be a per-property setting, `{ check: [...], ignore: [...] }`. The default checks
  typography, spacing, borders, radius and shadows and leaves layout (widths, offsets, transforms) alone, so a site no
  longer has to turn all sizes off. `sizes: true` still checks every property.
- A separate published date for the head: a collection's `fields.published`, or the `datePublished` of its `schema`,
  feeds `article:published_time`, so a site whose only date field is `modified` no longer shows the same time for both
  tags (docs/HEAD-KIT.md "Dates" says which field feeds which tag).
- The head writes `og:image:width`, `og:image:height`, `og:image:type` and `og:image:secure_url` for a share picture
  under `public/` or in the media folder, read from the file at build time (a small reader for PNG, JPEG, GIF, WebP, AVIF
  and SVG, no new dependency). The share picture's size also goes into the page's structured data.
- The organization settings reach every property search engines read: `slogan`, `numberOfEmployees` (a number or a
  range), `image`, `founder`, `areaServed`, a structured `address` (street, city, region, postal code, country; the
  plain text still works), `contactPoint` (a list with type, phone, email, area and languages), `location` (offices,
  each a Place with an address) and `hasOfferCatalog`. Each is checked in plain words and has its fields in Site
  settings → Search & AI → Organization.
- Schema builders for what a site sells: `serviceNode`, `offerNode` and `offerCatalogNode` in `@markstage/astro/seo/data`,
  and a collection `schema` of `type: 'Service'` (provider = the site's Organization, `areaServed`, `serviceType`,
  `offers`, `hasOfferCatalog`; docs/HEAD-KIT.md "Services and offers").
- A section can opt out of structured data: `structuredData: false` in a section's value makes no node for it (a `faq`
  section with no FAQPage). `head.structuredDataKey` in `markstage.config` names another key.
- `social.imageAlt`, with its own field in Site settings → Search & AI → Social: the default share picture keeps its
  description instead of falling back to the page's title.


## 0.6.0 (7 December 2026)

### Added

- A **Social** part in Site settings → Search & AI (docs/HEAD-KIT.md "Social"): the site name, page language, the card
  shape on X, the site's @handle, the default share picture and the site's icons are set once by the owner, kept in
  the `social` key of the head settings file and checked in plain words by `readHead` for the build, the server and the
  editor alike.
- A page of a JSON collection can have its own share card: a JSON collection may now name a `social` setting beside its
  `seo` one (docs/CONFIG.md "Page settings of a JSON collection"), and its pages get a **Search and sharing** button
  above the sections with the Google result and the social card preview, with the same fallbacks as an article.
- Field types from Astro's own zod schemas: `schema: { astro: true }` in `markstage.config` reads the site's
  `src/content.config.ts`, so a JSON page gets real field types without Keystatic. An enum is a dropdown (a missing
  value shows its default, and a required choice has no "(none)"), a discriminated union is the list of section kinds
  ("Add section" offers every one, also on a new page), `.default(x)` is what a new item starts with and is not
  written to the file, `image()` and `reference()` are an image picker and a pick from another collection, and an
  object with `src` + `alt` or `href` + `text` is an image or a link. Zod 3 and zod 4 are both read. The same
  schema is a free check: `markstage-server validate [<collection>[/<id>]] [--json]` runs it on the entries on disk
  and exits 1 when one is refused, with the path of each bad field (docs/API-SCHEMA.md). It reads the same way in
  `astro dev` and on the server.
- Editable list settings in MDX components: an array or an object written as plain data in a component's setting
  (`items={[{ q: 'Why?', a: 'Because.' }]}`, `cta={{ label: 'Go', href: '/go/' }}`, `tags={['a', 'b']}`) is no longer
  read-only. The side panel shows a list as rows, with a box for each field, to edit, add, move, duplicate and delete,
  and a group as a box for each field. A changed word is written as that one text in its own quote style (the git diff
  is one line); an added, moved or deleted row writes the list again in the style of the old one (quotes, bare keys, a
  row each, trailing comma, indent). Only data is ever written: a name, a call, a spread or a comment inside keeps the
  setting read-only, and so does a list inside an item or an empty list (docs/MDX.md "Lists and groups").
- Site settings as a real page: `settings: { collection, entry, page, parts }` in `markstage.config` opens one settings
  entry (the header, footer and pop-ups) on a real page of the site, and the editor takes fields from that page for any
  path inside the named parts, not only `sections.<n>.value`. The list on the left is the parts (nothing to add or
  move), text is typed where it stands, a part's other fields are in the side panel, and the More menu leads there. A
  page that marks any other key of the entry (SEO, code injection, a section) changes nothing. It replaces the workaround
  of locked fake "sections" for settings (docs/SETTINGS-PAGE.md).

- A head component: `<Head>` from `@markstage/astro/seo` writes a page's title, description, robots, canonical,
  hreflang, icons, Open Graph, Twitter tags and one structured-data (JSON-LD) graph from the entry's own fields, the
  collection's `seo` and `social` settings, `locales` and the head settings file, so a site no longer keeps its own
  `Seo.astro` (docs/HEAD-KIT.md "The head component"). `headFor` and `headHtml` (`@markstage/astro/seo/data`) give the
  same head without Astro.
- Structured data from the fields (docs/SEO.md §1, now built): a collection's `schema` (`{type: 'BlogPosting',
  datePublished: 'date', image: 'cover.src', …}`) builds its JSON-LD at build time, so the headline can never differ from
  the visible title; an FAQ or video section makes its own FAQPage or VideoObject; the Organization comes from a new
  `organization` part of the head settings, edited in Site settings → Search & AI → Organization.
- The company template builds its head with the shared model instead of its own tag and graph code.
- WordPress importer: JSON sections, and a WPGraphQL source. A converter rule may say `"section": "hero"` in place of
  `component`: each wrapper it matches becomes a section `{discriminant, value}` of a JSON page, in the order the old blocks
  stood, with the same props sources and a new `html` source; the text between them is one section of the `sections.rest`
  kind (as Markdown or clean HTML), and text that has no place is noted. A headless site that blocks the REST API is read
  through WPGraphQL (`via: "graphql"`, `--graphql`): every content type, its media and authors, an SEO plugin's fields
  (`seo`) and any other selection (`fields`), with only GET requests, tested on recorded answers (docs/IMPORT.md).
- WordPress importer: media paths, no double files, and more SEO fields. `media: {keepPaths: true}` keeps a picture's
  upload folder (`2024/05`) instead of this month's, and a picture whose bytes a library file already holds (found by size,
  then SHA-256, in any folder) is used and not stored again. Rank Math's robots and focus keywords (and Yoast's focus
  keyword) now come over from an export and from the REST head (`seoRobots`, new `focusKeywords`), and any other post meta
  can be mapped with `meta.<key>`; PHP-serialized meta is read as the list it holds (docs/IMPORT.md).
- The Import screen has WordPress through GraphQL (the address, the search plugin and more fields, under "The site's API") and the "Where pictures are kept" choice (`keepPaths`), on the first step and when planning again, so it matches the API and the command line (docs/IMPORT.md).
- A sitemap and robots.txt in the head kit (docs/HEAD-KIT.md "Sitemap and robots.txt"), switched on in Site settings →
  Search & AI: `sitemap.xml` lists exactly the pages the kit already treats as indexable (live, not noindex, not the 404
  page, not a redirect, its own canonical), with `lastmod` from each page's own date, `hreflang` alternates with
  x-default (only for sets that point back) and, when asked, pictures; past 50,000 addresses it becomes an index.
  `robots.txt` has the sitemap line, the paths to keep every crawler out of and one block per AI crawler the owner
  chooses to keep out (GPTBot, ClaudeBot, Google-Extended, PerplexityBot, CCBot and others). Both are off until switched
  on, and a file the site builds itself is kept. The company template uses them in place of its own.
- A built-in redirects store (docs/REDIRECTS.md): `redirects: true` in `markstage.config` uses a shipped hook over
  `src/site/redirects.json`, so a site no longer writes its own. The Redirects screen, moves and the import all use it;
  the build writes `_redirects` (Netlify, Cloudflare Pages) with chains followed to their end, a small redirect page at each
  old path for a static host, and with `nginx` two nginx maps, and spreads the root copy's redirects over the regional copies
  that are named in `locales`. A loop is left out and named. A site's own hook keeps working.
- Import of redirects from other tools (Redirects screen: Import, and `markstage-server redirects import`): a Rank Math or
  Redirection CSV export, and the old-id list (`/?p=123`) the WordPress importer writes. A dry run first; every row that
  is not a plain old path to a new address (a pattern, a switched-off row, a 410) is named with its row number; an old
  address the site already redirects elsewhere keeps its place unless asked.
- A release line for the site itself (`@markstage/astro/release`, docs/RELEASES.md "A site's own release line"): the version
  from the site's `package.json`, the build number from the commit count (or `MARKSTAGE_BUILD`), and the build time in
  `MARKSTAGE_TIME_ZONE`, so a build on the server and one on a laptop show the same line and the number never goes down. A
  shallow clone is named, since its count is too small. The company template shows it in its footer.
- A design-value check, `markstage check tokens` (docs/DESIGN-TOKENS.md), for a site with `design.tokens`: no raw colour or
  size typed into a component's CSS, every `var()` defined, and every colour in a component token a semantic colour
  (`var(--color-…)` or a `color-mix()` of one), so the colour, font and size pickers reach every part. Each problem is a
  `file:line` with plain words; `--json` for a build step. The company template runs it (`npm run check:tokens`).

### Fixed

- Astro 7.4.14 for the site packages, the examples and the company template: it clears two moderate advisories
  (GHSA-mh32-jxcr-mh9f, GHSA-r3h5-4585-7x3w).
- The preview dev server: a port taken by another program between the check and the dev server's own listen is
  retried on the next free port, and a dev server that stops while starting now says why.

## 0.5.0 (26 November 2026)

### Added

- The head kit (docs/HEAD-KIT.md): with `head` in `markstage.config`, `astro build` gives every site what AI tools,
  feed readers and analytics need, set by the owner in the editor (Site settings → Search & AI, Tracking) and kept as
  one JSON file in the content repo. A Markdown copy of every indexed page next to it (`/posts/hello.md`, the home
  page `/index.md`), made from the built page, so Markdown, MDX and JSON pages are all covered; the OKF bundle
  (`/okf/index.md` and one file per page, linked to each other); `llms.txt` and `llms-full.txt`; RSS feeds of the
  collections the owner picks; and one tracking loader for Google Tag Manager, Google Analytics 4, Ahrefs, Skald and
  Plausible, set by ID only (no pasted code), started only on a page the visitor sees, allowed in the page's own CSP.
  Each gets its `<link>` in every page's head. `@markstage/core/head` checks the settings for the build, the server
  and the editor alike; the tolerant HTML reader is now `@markstage/core/html-tree`. A page that is not live
  (protected, draft, scheduled) is never copied or listed, even while it is still in the output folder; release
  previews, branch previews and the checks build with `MARKSTAGE_NO_TRACKING=1`, so they never count in analytics.
- A picture fetched from a web address keeps that address: an import from a list of addresses, an AI agent's
  `add_image` with `url` (also into a release), or an upload with `?source=<address>`. The media library shows it as
  "Fetched from", so a person can open where it came from and check its licence (`credit`, docs/API.md "Media").
- AI agents can make small edits cheaply: the MCP tool `edit_entry {collection, id, version, edits: [{find, replace,
  all?}], release?}` sends only the words to find and what to put there, not the whole file, and answers with only
  the changed lines. Without `release` it changes a draft as `update_entry` does; with `release` it puts the change
  into that release as `add_to_release` does, with the same rules (version, locks, synced blocks). An edit that finds
  its text in no place, or in several, is refused in words and nothing changes. `get_entry` takes `find` too, to read
  only the passages around a phrase instead of the whole source (docs/API-MCP.md "Small edits").
- `markstage-server live <commit>` tells Markstage which commit is live after a deploy made outside it (by hand, from
  CI, a script of your own), so its status, history and an AI agent's `env_status` stop showing the last commit
  Markstage deployed itself (docs/DEPLOY.md).
- AI agents can read why a publish failed: the MCP tool `get_job {job}` gives a job's status, its steps, the error
  and, for a failed job, the failed step's own output (a check's words), so an agent reports and fixes a refusal
  itself instead of waiting. A step that only warned (the push after going live) gives its own words too (`output`
  on each failed or warned step). `get_job` also takes `wait` (up to 90 seconds) and answers when the job ends, so an agent
  asks once instead of again and again.
- AI agents can start a release: the MCP tool `create_release {name, description?}` (an `mcp:draft` token, editors and
  above) opens one that is never scheduled, so an agent can make a change end to end without a person opening the
  editor: `create_release`, then `add_to_release` and `add_image`, then `publish_release`.
- AI agents can add pictures: the MCP tool `add_image` (an `mcp:draft` token) takes one picture from a web address
  or as its bytes in base64, with alt text, and answers what to write in an entry (`use.field` for a cover or image
  field, `use.markdown` for the text). It goes through the editor's own upload, as the token's person: the type told
  from the bytes, never SVG or a PDF, re-encoded, named and listed in the media library, the size limit, the role's
  rights (an address is an import: author and up). An address is fetched through the same guard as the media import,
  so nothing on the server's own network is reached. Without a release the picture is committed like an upload, its
  commit naming the agent; with `release` it waits in that release and goes live with the page that shows it, in
  one commit. A site whose media folder is under `public/` (put on the site as it is) always needs a release
  (docs/API-MCP.md "Pictures").
- Docs: a reverse proxy must pass `Authorization: Bearer mst_…` through to Markstage, or AI agents and the command
  line cannot sign in; basic auth in front of the editor is not forwarded and is left off for the MCP and `/env`
  addresses; an nginx example, and the sign that the header is lost (docs/SECURITY.md "Operator checklist",
  docs/API-MCP.md "Tokens").
- The MCP endpoint takes a request big enough for a picture at `media.maxBytes` in base64 from a token that may
  draft; every other request keeps `maxBodyBytes`. A picture an agent puts into a release is named with its other
  items (`mcpItems`), and a scheduled release refuses it, as it refuses an entry.

- The WordPress import moves a whole site (docs/IMPORT.md "WordPress in depth"). Every public custom post type is
  read (REST: `/wp-json/wp/v2/types`; an export: every `post_type` in it), listed in the plan with its count, and
  mapped to a collection with `types`. Each entry keeps its real path, a child under its parent, and a collection
  with a url field writes it there. With an application password every list is read with `context=edit` (the block
  markup itself, drafts too); a list that refuses it is read as the public sees it, with a note. Only GET requests
  are sent.
- ACF fields (`acf.<name>`) and Rank Math's head (title, description, robots, share picture, canonical, read from
  `rankmath/v1/getHead` two at a time) map to front matter keys. New field roles: `seoRobots`, `seoImage`,
  `canonical`.
- New mapping keys: `publicUrl` (links, canonicals and old addresses on the WordPress host become the public
  address), `only` (one part of the site at a time) and `ids: 'path'` (ids from the whole path). CLI: `--public-url`,
  `--only`, `--rules`.
- Converter rules (docs/IMPORT.md "Converter rules"): a per-site JSON file turns old HTML patterns (by class) into MDX
  components, with props taken from headings, text, Markdown, lists, links, pictures, question and answer pairs and
  repeated items. The plan notes blocks with no rule and words a component did not keep. A site keeps its rules file
  in its own repository.

- The real page on the server, too: with `canvas.shell` on, the built editor on a Markstage server draws each
  article inside its real page, as `astro dev` does (the site's header, columns and footer, its widths and
  breakpoints, "What readers see"). The page is the entry's last build: the site's own (`verify.public`, or
  `verify.private` for a protected page) or a share link's build of the draft, whichever is newer. A draft never
  built yet opens on the sheet of paper with a quiet note, "The page around the text shows here after the site's
  next build." API: `GET preview/:c/:id/shell` (signed in) answers the page's HTML and its own stylesheets of the
  same build as JSON, with an ETag; `GET /markstage/shell-frame` is the sandboxed frame the page's first `<head>`
  scripts run in (docs/CANVAS-FIDELITY.md "On a server").
- Safety: no script of the page runs on the CMS origin (the same sanitising as in dev; head scripts only in a frame
  with no origin), no file is read outside the build folder, nothing is fetched by address (a stylesheet or
  `@import` on another host is left out), and the page (4 MB) and its stylesheets (2 MB each, 8 MB and 64 in all)
  are capped. The built site's fonts and images (`/_astro/…`) are answered on the CMS origin to signed-in people.
- `markstage build-editor` fences the editor's own copy of the site's CSS out of the page around the canvas, as
  `astro dev` does at run time. The fidelity guard takes `--page-base` and `--storage-state` (`pageBase`,
  `storageState`) to measure a server's canvas against the built site.
- The fidelity guard checks contrast too, in every theme: every run of text on the canvas and in the article around
  it at least 4.5:1 against what is really behind it (`canvas-contrast.mjs`). Markstage runs it at 1440 and 390,
  light and dark, on the example blog in `astro dev` and on a server, on the starter, and on the live demo.

- AI link suggestions (Post settings › Topic and links › Suggest links with AI, on a site that keeps topics): up to
  five pages of the site's own link index to link from the open article, each with the words to link and one line on
  why. The server checks every suggestion before a writer sees it: the page is there, live or a draft the writer may
  see, not linked from this page yet, and the words are in the text; anything else is left out and counted. Add link
  links the words on the canvas as one change (⌘Z takes it back, ⌘S saves only that link); Dismiss drops it.
- Suggest a fix in the SEO check: for a search title or description that is too long or too short, a missing
  description, a heading out of order or empty, vague link words such as "click here", or an image with no alt text.
  The fix shows under the problem as a diff with Accept, Edit then accept and Reject, and the server drops an answer
  that would not fix the problem (a "shorter" title that is not shorter, a heading level still out of order).
- The SEO check now names vague link words ("click here", "read more"), with the same list as the link map's Health.
- Each new state has its URL (`?s=1&suggest=links`, `?side=seo&suggest=fix&fix=<id>`); Back and Forward walk them.
  With AI off the buttons are not there, and a link that asks anyway says why. API: the `links` and `fix` kinds, and
  `problem` on the `seo` kind (docs/API-AI.md).
- Translate the site with AI (Languages › Translate the site with AI, `#/translate`): an AI draft of every entry's
  title and description in one region, in one run. The plan comes first and writes nothing: how many entries, about
  how many characters and tokens, how long under the person's AI limits, and which are skipped and why (translated
  already, a draft waiting, the role cannot write that region's words). The run goes on on the server (leave the page
  and it carries on), waits for the minute's limit, pauses at the day's, and can be paused, resumed and cancelled.
  The report lists what was drafted, skipped and failed, in plain words, with a To review list.
- The drafts are kept beside the site in `markstage/translations/<code>.json`, 25 to a commit in the name of the
  person who ran it, never in a page: nothing is published and nobody's words are replaced. Post settings shows a
  waiting draft first ("Review the AI draft"): Accept puts it in the fields and ⌘S saves it as any change; Discard
  drops it. A draft whose field someone has written since is done with.
- Editors and up may run it, or a custom role that writes that region's words; a token or an agent may not. Each ask
  is audited as `ai.suggest`, the run as `translate.*`. On the server: `markstage-server translate --to <locale>
  [--only <collections>] [--include-translated] [--dry] --as <email>` (docs/API-TRANSLATIONS.md).
- More than one server process on one data dir (docs/SCALING.md, docs/DEPLOY.md "Several server processes"). Run
  several `markstage-server serve` processes on one machine, each on its own port, behind one address. They behave
  as one server:
  - the limits count across all of them: sign-in misses per address, share-link tries, wrong tokens, AI asks a
    minute and a day, MCP calls and publishes, and live redirect tests;
  - edit locks and who has an entry open are shared;
  - one job runs at a time, whichever process started it, and its log is live on every process;
  - saves to the site repo take turns through a lock file in the data dir (`repo.lock`), so two saves at once are two
    clean commits.
- One process holds the "primary" role and runs what must run once: the scheduler, backups, the digests, webhook
  sends, the preview and share-link listeners. When it stops, another takes the role within a few seconds. A
  process that stops mid-job leaves its job failed, with "The server process running this job stopped.", and a site
  translation it ran paused, to resume on any process.
- New config: `processes.leaseSeconds` (30 by default), how long the heartbeat of a process in another container
  may stand still before its locks free themselves. On the same machine a crashed process's locks free at the next
  heartbeat, and a live one (paused, or after a clock jump) keeps them: a process is never taken for stopped by the
  wall clock alone, and work under a lock checks it still holds it before each step (docs/SCALING.md, "Clock jumps
  and pauses").
- A flood of share-link tries no longer fills the database: a refused try is not stored, an IPv6 address counts as
  its /64 (for sign-in misses and wrong tokens too), and passed tries are deleted within a minute.

- The packages are ready for npm (not published yet): each of `@markstage/core`, `editor`, `astro` and `server` has a
  `files` allow-list, so a tarball holds only what runs, its README, the LICENSE (Elastic License 2.0) and the NOTICE;
  no tests, e2e tests or fixtures. Before and after, files and size unpacked: core 73 and 553 KB to 47 and 323 KB,
  astro 35 and 197 KB to 28 and 138 KB, editor 389 and 2.7 MB to 345 and 2.6 MB, server 354 and 3.7 MB to 184 and
  1.7 MB. Each has npm metadata (repository and directory, homepage, bugs, keywords, `engines.node >=22.13`,
  `publishConfig` with provenance) and names the others at exactly its own version.
- A package guard in `npm run test:scripts` packs each package for real and fails on a test or fixture file, anything
  secret-like, a missing entry point, a package over its size budget, a site's name or wrong metadata. A new CI job,
  "npm install test" (`npm run test:npm-install`, on Node 24 and 22.13), installs the four tarballs in a new site
  from the starter and runs `astro build`, `markstage build-editor`, `astro dev`, the server, and a post saved in the
  editor in Chromium as a git commit. Astro 7.4 itself needs Node 22.23.4 or newer on the 22 line, so on 22.13 its
  build runs on Node 24 and `astro dev` is left out; the install, the editor build, the server and the save run on
  22.13.
- `.github/workflows/npm.yml` publishes the packages on a `v*` tag in the public repo, with provenance, by npm trusted
  publishing (or a token); it does nothing until the owner turns it on. The first publish, from a laptop, and the
  one-time setup: docs/PUBLISHING.md "npm".
- `create-site.mjs --npm`: a new site from the starter that takes `@markstage/astro` from npm instead of `vendor/`
  (docs/STARTER.md).

### Fixed

- An entry's `modified` date now follows every real change, not only a person's JSON save: a Markdown save, a
  change made from the source, a release item, an AI agent's `add_to_release` or `update_entry`. It is written in
  the format the entry already uses (a plain date, or a date and time in UTC); a change that sets the date itself
  keeps that value, and a change to nothing or to the status only leaves it alone. Before this, a page an agent
  changed kept its old date, so the site's structured data and sitemap said it had not changed.
- The import's MDX output escapes `{` and `}` in text, and takes out chat-assistant citation markers
  (`:contentReference[oaicite:…]`) with a note. The Custom HTML note fires only for a form or an embedded player.

- Installed from npm, two things broke that a linked checkout never shows: the editor in `astro dev` did not open
  (core's CommonJS, `extend` through unified, reached the browser as it is; the integration now has Vite pre-bundle
  core when the editor sits in `node_modules`), and the editor's footer said `v0.0.0` (the release line looked for
  Markstage's package.json beside `node_modules`; it now falls back to the package's own version).

- The canvas in a dark editor drew the page in colours its readers never see: the site's dark colours turned on for
  a page that nothing turns dark for readers (the example blog), and its code blocks as a light box with light text
  (1.2:1). The canvas now shows the page as a reader in the editor's colour scheme gets it: the site's dark colours
  only when the page follows the system's scheme itself, the browser's own text colour, scheme and window background
  where the page sets none (never the editor's), and code blocks in the colours the site's highlighter gives the
  page's (docs/CANVAS-FIDELITY.md "Colours: the page as readers see it"). The example blog's own dark colours now
  cover its code blocks, rules and "More on this topic" too.
- The canvas on the starter drew the title twice: a title inside a header of the page's (`header > time + h1`) is
  now the editor's title, in its place.
- Security review of the canvas's page route (5 Nov 2026): a page with tens of thousands of stylesheet links no
  longer stalls the server (one pass, stopped at 64 `.css` files); a page over 4 MB is never read, and a redirect-stub
  check reads a file's head only (also in Redirects and Environments, and the page-type checks read at most 4 MB of a
  built page; a protected page is streamed); the answers kept in memory have a 64 MB budget; the answer is
  `no-store` (the editor keeps it in memory); and the page around the canvas keeps only the web's addresses, read as
  a browser reads them (`java&#9;script:` and the like are dropped), drops SVG `set`/`animate*`, and holds every
  link, image-map area, form button and form. The same one-scan-per-item pattern was fixed in an imported page's
  images, an import's review and plan, and moving many pages.
- An import's report now says what its plan left out before any item was made: a kind with no collection chosen
  ("4 products left out") and things not brought over (menus and the like), in the Import screen and on the command
  line, as the plan did (`counts.left` and `counts.other` in the result).

## 0.4.0 (4 November 2026)

Everything the 0.3.0 roadmap listed for 0.4.0: MDX editing; imports from WordPress, Ghost and Prismic (the WordPress
one proven on a real 148-post site's export); a ready server image and a starter site; a live demo in the browser;
AI writing help, OpenAI-compatible and Ollama providers, and an MCP publish tool behind the publish rules. The site and
the editor have a new look, and every label is in sentence case.

### Added

- Import a site from WordPress, Ghost or Prismic in one step (More tools › Import a site, or
  `markstage-server import`): posts and pages, images and files, authors, categories and tags, search titles and
  descriptions, and every old address sent on to the new page. WordPress from its export file or REST API (with an
  application password), Ghost from its export or Content API, Prismic from its API. Gutenberg, classic HTML,
  Lexical, Mobiledoc and Prismic rich text become clean Markdown; a block, shortcode, card or slice that cannot be
  converted is marked "Import note:" in the text and listed for review. A dry run shows the whole plan first ("142
  posts, 18 pages, 1,204 images; 6 slugs already exist; 31 images need alt text; 4 blocks we could not convert");
  the run is a background job, committed in batches by the person who ran it, and everything arrives as a draft.
  Running it again changes nothing. Every request goes through the SSRF guard, and a password, key or token is
  used for the one read and kept nowhere (docs/IMPORT.md).

- A live demo at https://spcaeo.github.io/markstage/demo/: the real editor on the example blog, in the browser
  with no sign-up. A save runs the same Markdown writer as a server and shows the git diff it would commit; edits
  stay in the browser tab, and Reset demo clears them. Publishing, users, settings and the other changes answer
  "Not in the demo" with a link to the install steps. docs/DEMO.md says how it is built and recorded.

### A ready server image and a starter site

- A ready server image: `ghcr.io/spcaeo/markstage`, for amd64 and arm64, published by GitHub Actions when a
  release is tagged in the public repo, with an SBOM and build provenance. Until the first such release, build it
  from a clone (`docker build -f deploy/Dockerfile -t markstage-server .`). docs/DOCKER.md.
- One `docker run` next to a site's git folder runs Markstage: on its first start the image writes a config, installs
  the site's packages for Linux and builds the site's editor; it rebuilds the editor at every start. Secrets come from
  the environment or from files, never from the image. The Dockerfile now has two stages, runs as `node` with tini,
  and carries ssh for pushes to a shared remote.
- CI builds the image on every push and pull request and smoke-tests it on a new site: health, the site's editor, the
  sign-in setup, the API, and a publish that builds and deploys inside the container.
- A starter site (`examples/starter`): a small Astro blog with Markstage set up, Markdown posts, an MDX guide with a
  component, light and dark, and the "Edit this page" button. `node scripts/create-site.mjs my-blog` copies it to a
  folder of its own with Markstage's packages in `vendor/` (they are not on npm yet), installs it and makes the first
  commit; `--update` brings a site's packages up to the clone's. docs/STARTER.md.
- The server takes the built editor's folder from `MARKSTAGE_EDITOR_DIR` too.
- `deploy/compose.yaml` runs a published image with `MARKSTAGE_IMAGE`, keeps the site's Linux packages in a volume,
  and takes the address from `MARKSTAGE_PUBLIC_ORIGIN` when it is set.

### AI writing help, more AI providers and an MCP publish tool

- Writing help on the page: select words in one paragraph, heading or list item, then "Improve with AI" in the
  format bar (Alt+F10 reaches it from the keyboard). Rewrite, Shorten, Fix spelling and grammar, or Change tone
  (friendly, formal, confident). The suggestion shows beside the words as a diff; Accept, Edit then accept, or
  Reject. Accepting is one change you can undo with ⌘Z, and nothing saves by itself. Each step has its URL. The
  server's new suggestion kind is `rewrite`, with the same rights, sizes, limits and audit as the others.
  docs/API-AI.md.
- More AI providers: `ai.provider` may be `openai`, for any OpenAI-compatible endpoint (OpenAI, Azure OpenAI with
  `keyHeader: "api-key"`, OpenRouter, Together, LM Studio) at `ai.baseUrl`, or `ollama` (http://127.0.0.1:11434 by
  default, no key). Https or a loopback address only. They have no default model: until the owner names one in
  `ai.model`, AI is off and the editor says so. Anthropic stays the default.
- `GET ai?check=1`, for owners and administrators: asks the provider for its models and says whether the named one
  is there, audited as `ai.health`. `GET ai` now gives `reason` (`key` or `model`) when AI is off.
- An MCP publish tool, `publish_release`, for a token with the new `mcp:publish` scope. Only an owner or
  administrator can make such a token, and the Tokens screen warns plainly beside the box and on the made token. The
  site's checks run first and a failed one refuses it; then the person's own publish route decides (their role now,
  the promotion rules, the publish rules, the version). Each publish is one commit named "published by an AI agent
  for <person>, via MCP: <token>", audited with `via: 'mcp'`, at most 5 an hour per token. docs/API-MCP.md.

### Changed

- The editor writes every label in sentence case, never in capitals: the drawer's groups ("Content", "Site & team"),
  card headings like "New AI assistant token", list and palette headings, tags and chips. They keep their place with
  size, weight and colour instead. A test (scripts/sentence-case.test.mjs) keeps capitals-only styling out of the
  editor, the Astro package and the server.

### Fixed

- With the drawer folded to its rail, the top bar at 1280 to 1440 pixels wide with unsaved changes no longer
  pushes Publish, Save and the account button off the screen: its buttons give up their words first, as they do
  with the drawer open.
- Saving a page in the page view after its first save no longer writes "null" into the page or stops with an
  error.

### MDX

- Markstage now edits MDX files. MDX too: code stays locked, prose is editable. A collection with
  `format: 'mdx'` lists its `.mdx` files, and they open on the canvas like Markdown (docs/MDX.md).
- The two promises hold for MDX: open and save with no edit leaves the file byte for byte the same, and an edit
  changes only what was edited.
- Imports, exports and `{expressions}` are kept exactly as written and shown as quiet locked lines ("Uses 2
  components: Callout, Chart"). The editor will not delete or move them.
- A component is a card with its name and settings. Text, number and on/off settings change in the side panel; the
  save rewrites only that value and keeps its quote style. Settings that are code are shown read-only. The text
  inside a component (a Callout's words) is typed in like any other text.
- What the writer types never becomes code: `<`, `{` and a line starting with `import` or `export` are escaped.
- A file the MDX reader cannot read opens read-only in Source mode with a plain message and its line, and the server
  refuses a save over it.
- A contributor may change words and simple settings in an MDX file, never the code.
- The example blog has an MDX guide with a Callout and a Chart.
- New dependency: `remark-mdx` 3.1.1 in `@markstage/core` (its licence is listed in NOTICE).

## 0.3.0 (3 November 2026)

The first public release: the source is on GitHub under the Elastic License 2.0 (source-available, free to
self-host), with a website, docs and a sourced comparison at https://spcaeo.github.io/markstage/.

### Security

- A security review: its findings are fixed or, where a trade-off stays, written down in docs/SECURITY.md. Among
  them: a link to `javascript:` (or a trick that hides it) is refused for every role, the preview page can no
  longer press Save or pick what the pages editor edits, a file outside the build is never served, a signed-out
  visitor cannot tell which files the repo has, and only people who can promote or sync can make the server
  fetch, at most once every 30 seconds.
- Sign-in lockouts now hold the account and the address together, so one person's wrong passwords cannot lock
  someone else out.
- The public release address (`/markstage/api/release`) answers with the release line only.

### Fixed

- The findings of two quality passes, for example: a title longer than 300 characters is refused with a plain
  message instead of being cut, a title with no Latin letters (Arabic, emoji) gets a dated address, a scheduled
  post can be un-scheduled, a bad entry can no longer stop every build, and on a phone Save and Publish stay on
  screen.
- The release line in the footer uses plain spaces on every machine.

### New

- Images & files can list the pictures the site already has.
- The site's preview starts warm with Markstage, so the first preview opens quickly.
- Dependabot keeps the dependencies and GitHub Actions up to date, and CI runs every check, every package's tests,
  the browser tests, a dependency audit and a secrets scan on each push and pull request.
- `SUPPORT.md`, issue forms, a pull request template and this changelog; a pre-commit secret scan.

## 0.2.0 (2 November 2026)

The first numbered release. Everything below is in it.

### Writing on the real page

- The editor draws each entry inside the site's own page shell, with the site's components and CSS, so a writer
  sees what a reader will see. Alt text, captions and links are edited where they appear.
- Saves are surgical: opening and saving changes nothing, and moving a block and moving it back gives the same
  bytes. Every save is a clean git diff of exactly what changed.
- Never lose typing: local recovery copies, retry when offline, a three-way merge when two people edit, and
  "Sign in again" that keeps the text.
- Blocks move by keyboard, by the grip or in the Outline; find and replace; images edited on the page; Light, Dark
  and System themes for the editor; plain words everywhere.

### Pages and the Library

- JSON pages are edited on the page itself, with their sections and fields in a panel.
- One Library of templates, sections and snippets, with synced copies (Apply, Undo, Detach), packs to export and
  import, and sections dragged from the Library onto the live page.
- A section gallery that draws every section type and variation alone.

### Running the site

- A secure server: sign-in with two-factor codes and single sign-on, roles and custom roles, invitations, and
  every rule the screens show also enforced on the server.
- Publishing as background jobs, scheduled publishing, releases that publish several changes together, share
  links for previews, and rollback of a bad release.
- Environments: staging next to production, with plans, promotion rules, sync and rollback.
- Media library, menus, redirects, categories and tags, authors, a page tree, bulk changes, trash, locks, backups
  and translations.
- Forms with an inbox, spam handling, alerts and a daily digest; optional sending to a CRM and an analytics tool.
- Site check-up: SEO checks while writing, publish rules, links and a topic map, broken links, speed from field
  data, and what the host serves for every address.

### Packages and deploy

- `@markstage/core` (the Markdown and JSON converter and its checks), `@markstage/editor`, `@markstage/astro` (the
  Astro integration and the `markstage` command) and `@markstage/server` (the server, `markstage-server` and
  `markstage-deploy`).
- A Docker image and compose file, nginx recipes and a publish gate (docs/DEPLOY.md), with every secret as a
  placeholder.
- An example blog (`examples/blog`) to try the editor on.
- The release line `v0.2.0 · build N · <date and time>` in the editor's footer and from the server.
