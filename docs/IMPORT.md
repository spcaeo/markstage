# Importing a site from WordPress, Ghost or Prismic

Markstage brings a whole site over in one step: its posts and pages, images and files, authors, categories and tags,
search titles and descriptions, and every old address, sent on to the new page. You see the full plan first, with
nothing written; then the import runs in the background, in changes you can read one by one in the site's history.

Where: the editor's **More tools › Import a site** (`#/import`, editors and up), or `markstage-server import` on the
server. The routes are in docs/API-IMPORT.md ("A whole site"). Server code: `packages/server/src/import/`
(`convert/` reads each format, `site/` plans and runs).

Markstage is pre-release. The importers are tested on export files and API answers made from each product's public
documentation (`packages/server/test/fixtures/import/`), and the WordPress importer on two real sites, one from its export and one through its
REST API ("Proof on a real site" below). Ghost and Prismic have not yet been tried on a real site. Check the review list after
an import, and tell us what did not come over well.

## The steps

1. **Choose where it comes from**: WordPress, Ghost or Prismic.
2. **Give the source**: upload its export file, or give its API's details.
   - WordPress: the export file (Tools › Export › All content, an `.xml` file), or the site's REST API
     (`/wp-json/wp/v2`). Drafts and private posts need a user name and an **application password** (Users ›
     Profile › Application Passwords).
   - Ghost: the export file (Settings › Labs › Export your content, a `.json` file) with the old site's address
     (an export does not say where the site was), or the Content API with a custom integration's key.
   - Prismic: the repository's name, an access token if it is private, and, if you want the old addresses sent on,
     each custom type's old address pattern (`blog_post=/blog/{uid}/, page=/{uid}/`).
3. **Read the plan.** One line says it all, for example "142 posts, 18 pages, 1,204 images; 6 slugs already exist
   (kept both); 31 images need alt text; 4 blocks we could not convert". Below it: what would be created, updated or
   left alone, the new authors, the old addresses, and tabs for each list (Pages and posts, Images and files, To
   review, Old addresses). Change where things go and plan again as often as you like. Nothing is written.
4. **Run the import.** It runs as a background job (Scheduled & history follows it), in four steps, each its own
   change in the site's history, by you:
   - images and files, 50 to a change ("Import 50 media files from WordPress (batch 1 of 3)");
   - the new authors, in one change;
   - the posts and pages, 25 new ones to a change; an update (a second run) one change each;
   - the moved addresses, in one change.
5. **Read the report and the review list**: each note links to the page or picture to look at.

Everything comes in as a **draft** in a collection with drafts. A page that was published on the old site is listed
as such; publish it when it is checked. The moved addresses go live with the next publish.

## What comes over

| | WordPress | Ghost | Prismic |
|---|---|---|---|
| Posts and pages | posts, pages and every public custom post type (a portfolio, case studies), each to the collection you choose; a child keeps its parent's path | posts and pages | documents of every custom type; each type goes to the collection you choose |
| The text | Gutenberg blocks and classic HTML, as clean Markdown | Lexical and Mobiledoc, as clean Markdown | rich text as Markdown; slices as sections where you map them |
| Pictures and files | the pictures the pages use, at their original size (not the `-300x200` copies), and PDFs they link to | the pictures, at their original size (not `/size/w600/`) | the pictures, from the Prismic CDN, keeping their crop |
| Alt text | the attachment's alt text, else the image's own | the card's alt, the feature image's alt | the image's alt |
| Authors | each post's author, made an author of the site when it has none by that slug | the post's authors (the first is its author) | an `author` text field |
| Categories and tags | both (not "Uncategorized") | tags (not internal `#` tags) | tags |
| Search title and description | Yoast or Rank Math, their variables filled in; through the REST API, Rank Math's own head for each page (title, description, robots, share picture, canonical) | meta title and description | `meta_title` and `meta_description` |
| Cover picture | the featured image | the feature image | `featured_image` (or `image`, `cover`, `hero_image`) |
| Dates | published and updated | published and updated | first and last publication |
| Old addresses | the permalink, `?p=`, `?page_id=`, attachment pages, `?attachment_id=`, the uploads paths | the address pattern you give (default `/{slug}/`), `/author/<slug>/` | the pattern you give per type |

What becomes a note instead (in the text as "Import note: …", and in the review list):

- **WordPress**: dynamic blocks drawn by WordPress when the page is shown (latest posts, a search box, a calendar);
  a plugin's block with no HTML of its own; a reusable block (`wp:block`); shortcodes other than `[caption]`,
  `[gallery]`, `[embed]`, `[video]`, `[audio]` and `[playlist]` (their inner text is kept).
- **Ghost**: cards other than image, gallery, bookmark, callout, embed, code, HTML, Markdown, divider, button, toggle,
  header, video, audio and file (a signup or product card, for example); a members-only post is noted, since here it
  becomes a normal page once published; a post that was only sent as an email comes in as a draft.
- **Prismic**: a slice with no words and no section mapped for it.
- **Everywhere**: an embed (a video, a map, a tweet) becomes a link to it; a script, a form, a style or an iframe is
  left out and noted; a picture from another site stays a link to that site; a link to an old page that was not
  imported keeps its old address.

## WordPress in depth: custom types, ACF, Rank Math, the public address

**Custom post types.** Through the REST API every public type that `/wp-json/wp/v2/types` lists is read (not media,
not WordPress's own machinery such as patterns, templates and menus, not a type that is not viewable). An export file
gives every `post_type` it holds. The plan lists each type with its name, its count and where it goes ("types"), and
`types` in the mapping sends each one to a collection, or leaves it out with `null`. A type nobody maps is counted
and left out, as before.

**Real addresses.** Each entry keeps the path its page has on the old site: its permalink when published (so
`/portal-development/work/clinic-portal/` for a case study under a page), else the type's permalink template with its
slug, else its parent's path and its slug. A collection with a url field (`fields: {url: 'permalink'}`, for example)
writes that path into it, and the new page answers at the same address. `"ids": "path"` makes each id from the whole
path (`portal-development-work-clinic-portal`), so two children with the same slug under different parents do not
collide. A collection whose address is made from the id (`url: '/blog/{id}/'`) keeps using the slug.

**The block markup itself.** With an application password every list is read with `context=edit` and every status
(published, scheduled, drafts, pending, private), so the import gets the blocks as they were written (`content.raw`),
not the theme's HTML. A list WordPress will not give for editing (a host may refuse it) is read as the public sees it,
and a review note says so. Only GET requests are ever sent.

**ACF fields.** An entry's `acf` object (REST) or its ACF post meta (an export: the meta whose `_name` holds a
`field_…` key) is offered in the mapping as `acf.<name>`. Map it to a front matter key, for example
`"acf.contentLayout": "layout"`. An ACF field nobody maps is left out.

**Robots, focus keywords and other meta.** Rank Math's robots (`rank_math_robots`, a list such as `noindex, follow`) and
focus keywords (`rank_math_focus_keyword`, comma-separated, the first the main one; Yoast's `_yoast_wpseo_focuskw` too)
are read from an export's post meta, and from the head Rank Math gives the REST API. Map them with `seoRobots` and
`focusKeywords` (a list; a site's SEO setting with a `keyphrase` key gets it by default). Any other post meta is offered
as `meta.<key>` (WordPress's own bookkeeping, such as `_edit_lock`, is not): `"meta.subtitle": "subtitle"`. A value
WordPress saved as PHP-serialized text is read as the list it holds. A robots, focus keyword or canonical address the
source has and the collection keeps nowhere is said once in the review list, not dropped quietly.

**Media you already have.** A site that moved its files first, or runs `markstage-server media index`, should not get
every picture twice. `media: {keepPaths: true}` puts a picture of the old site in its own upload folder
(`/wp-content/uploads/2024/05/truck.jpg` is `<media folder>/2024/05/truck.jpg`, a Ghost `/content/images/2024/05/` the
same), instead of this month's. And before any picture is stored, the library is asked for a file with exactly the
same bytes (the same size, then the same SHA-256, in any folder): if one is there it is used, in the pages and in the
moved addresses, and nothing is stored; the run's log says so. A file the library does not hold comes in as usual.

**Rank Math's head.** When the site has the `rankmath/v1` REST namespace, the import asks Rank Math for each published
page's head (`/wp-json/rankmath/v1/getHead?url=<permalink>`, two at a time) and takes the title (`og:title` when there
is no `<title>`), the description, robots, the share picture (`og:image`, brought in like any picture) and the
canonical address. Map them with `seoTitle`, `seoDescription`, `seoRobots`, `seoImage` and `canonical`. The head's
JSON-LD is left out. A page whose head cannot be read keeps its meta fields, with a note.

**The public address.** Many sites run WordPress on one host (`cms.example.com`) and show it on another
(`www.example.com`). Give the public one as `publicUrl` (or `--public-url`). Every link, canonical and old address on
the WordPress host is then read as the public one. A link to a page that is imported goes to its new path; a link to
a page that is not goes to the public address, never to the WordPress host. Pictures written on the public host are
still fetched from WordPress.

**Through GraphQL.** A headless site (a Next.js or Faust front end) often blocks the REST API but keeps the WPGraphQL
plugin. Read it instead of the REST API with `via: "graphql"` (`--graphql`): the entries of every content type
(`contentNodes`: posts, pages, custom types), each with its author, featured picture, categories, tags and parent, the
pictures they use, and the users. It goes to `<site>/graphql` (`endpoint` says another address). Only GET requests are
sent, with the query in the address, never a mutation, one at a time and with the same limits and the same guard against
private addresses as every source. With an application password the entries come with every status and the block markup
itself (`content(format: RAW)`); without one, as the theme shows them, published only. The rest of the import is the
same as for REST: the mapping, the public address, `only`, the converter rules and the moved addresses.

Two options say what else to read from each entry:

- `seo`: `"rankmath"` or `"yoast"` adds that plugin's fields (title, description, robots, focus keyword, canonical
  address, share picture). The selections are in `wp-graphql.mjs` (`SEO_SELECTIONS`); a plugin version that names them
  otherwise is read with `fields`.
- `fields`: a GraphQL selection added to every entry, such as `... on Page { pageFields { contentLayout } }`. What it
  returns is offered in the mapping as `acf.<name>`, by the name of each key it adds (`acf.pageFields`). It must be plain
  selection syntax with balanced braces; a query, a mutation or a fragment is refused.

```sh
markstage-server import wordpress --url https://www.example.com --graphql --seo rankmath \
  --fields ./fields.graphql --user editor --password-file ./app-password.txt --rules ./rules.json --dry --as editor@example.com
```

On the Import screen, choose WordPress, then **The site's API**, then **GraphQL (WPGraphQL)**: it asks for the GraphQL address
(optional), the search plugin and the extra fields, beside the user name and application password. Every source's form
and the mapping step also have **Where pictures are kept** (this month's folder, or their old upload folder, `keepPaths`).

Tested on recorded answers only (`packages/server/test/fixtures/import/wpgraphql.json`, written from the plugin's
documentation), never on a live site.

**One part at a time.** `"only": ["/portal-development/"]` (or `--only`) plans just the entries whose path starts with
one of the paths given. The rest are counted as "outside". Links to them go to the public address now, and to their
new path once a later part brings them in. Run the parts one after the other with the same mapping.

## Converter rules: a site's own blocks as MDX components

A site built with a page builder or its own CSS classes has patterns Markdown cannot hold: a call-to-action box, an
FAQ with numbered questions, a row of cards, a list of steps. A rules file says, for one site, which old pattern
becomes which MDX component and where each of its props comes from. It applies to MDX collections only; in a Markdown
collection the usual conversion is kept, with a note. A pattern with no rule keeps today's behaviour. A rule can also make a **section of a JSON page** instead (below). Inline
`<style>`, `<script>` and JSON-LD are always left out and noted.

```json
{
  "components": { "CtaBand": { "import": "../../components/blocks/CtaBand.astro" } },
  "report": ["soa-", "t3-"],
  "rules": [
    { "match": "breadcrumb-wrapper", "drop": true },
    { "match": "t3-head", "keep": true },
    { "match": "callout_box", "component": "CtaBand", "props": {
        "heading": { "from": "text", "select": ".call_heading", "required": true },
        "text": { "from": "markdown", "exclude": ".call_heading, .wp-block-buttons" },
        "action": { "from": "link", "select": ".wp-block-buttons" } } },
    { "match": "callout_box", "component": "Callout", "children": { "from": "markdown", "required": true } },
    { "match": "faq_blog", "component": "Faq", "props": {
        "heading": { "from": "heading", "select": "h2" },
        "items": { "from": "qa", "question": "h3", "trimNumber": true, "required": true } } }
  ]
}
```

- **match**: a class (`"callout_box"`), several that must all be there (`["t3-cta", "light"]`), or
  `{"class": …, "tag": "section"}`. A `*` matches any letters (`"t3-*-awards"`). The first rule that matches and finds
  every `required` prop wins; when one does not, the next is tried and a note says why.
- **drop** leaves the wrapper out (a note quotes it when it had words). **keep** says the plain Markdown is right, and
  hushes notes inside it.
- **props**: each prop's source, `{"from": …, "select": …, "exclude": …, "required": …}`. `value` (a fixed value),
  `heading`, `text`, `markdown`, `list`, `link` / `links` (`{href, text}`), `image` / `images` (`{src, alt}`, brought
  in like any picture), `attr` (`name`), `hasClass` (`name`, true or false), `qa` (question and answer pairs, from
  `<details>` toggles, or from a `question` selector and what follows each; `trimNumber` takes "1." off), and `items`
  (each match of `select` with its own `fields`, up to three deep). A selector is the small CSS subset in the
  "Rules reference" below (tags, classes, attributes, inside, directly inside, commas).
- **children**: the component's inner Markdown; other rules apply inside it.
- **wordsFrom**: the component draws its words from the site's data (a file named here), so the old words are not
  checked.
- **report**: class prefixes of the site's own blocks. A block with one of them and no rule is noted once, with its
  heading, so you see which patterns still need a rule.

### The same rules as the sections of a JSON page

A page-builder site (Gutenberg patterns, Elementor, Divi) is mostly section pages. For a JSON collection with a
`sections` key (the mapping's `fields.<collection>.sections`, `sections` by default), a rule with `section` in place
of `component` makes a section, `{discriminant, value}`, of each wrapper it matches, in the order the wrappers stood in
the old page, with the same `props` sources:

```json
{
  "sections": { "rest": { "section": "prose", "field": "html", "format": "html" } },
  "rules": [
    { "match": "hero_wrap", "section": "hero", "props": {
        "heading": { "from": "heading", "select": "h1", "required": true },
        "lead": { "from": "text", "select": "p" },
        "action": { "from": "link", "select": ".btn" },
        "image": "image" } },
    { "match": "faq_blk", "section": "faq", "props": { "items": { "from": "qa", "question": "h3", "required": true } } }
  ]
}
```

- The text between the wrappers is one section of the `sections.rest` kind each: its `section` name, and its text under
  `field` as `format` `"markdown"` (the default) or `"html"`. Without `rest`, text between sections is left out and
  noted, never silently dropped.
- `html` is a source like `markdown`: the match as clean HTML (headings, paragraphs, lists, tables, links and pictures;
  nothing that runs, no attributes but addresses and alt text). Links and pictures are put to their new places as everywhere.
- A rule is a component (an MDX collection) or a section (a JSON one), not both; it has no `children` (put words in a prop).
  `drop` and `keep` rules serve both. A page with no section rule in the rules keeps its old behaviour (a `body`).
- A wrapper whose rule finds nothing it requires is not used and noted, and its words stay in the text between sections.
- The plan says how many of each section the rules made ("Converter rules made 1 hero, 1 faq").
- The section names are the site's own: the same schema (docs/API-SCHEMA.md) that lists its section kinds checks them at save.

After converting, the old words are compared with the props: words no prop kept are noted ("did not keep some of the
old words"). Simple text props are written as `heading="…"`, which the editor can change; lists and objects as
`{…}`, which it shows read-only. Each component's import line is put at the top of the file, from `components`. The
plan says how many of each component it made ("Converter rules made …").

Give the file as `rules` (the routes, as JSON) or `--rules <file.json>`. It is kept with the run, and planning again
uses it until another is given. A file that is not right is refused with the place named (422, field `rules`). Keep a
site's rules file in that site's own repository, next to its migration notes: it names the site's old classes.

## Rules reference

Everything a converter rules file can say, with one example each. The examples use `example.com` and made-up words.
Each part below was added with its own tests (`import-selectors.test.mjs` and the files named in each part).

A rules file is one JSON object: `rules` (the list of rules, first match wins), and optionally `components` (an import
line per component), `report` (class prefixes to note), `sections.rest` (a JSON page's text between sections) and
`links` (the link rules). Every source a prop can take, with one example:

| Source | Example | Gives |
|---|---|---|
| `value` | `{"value": "wide"}` | that value |
| `heading` | `"heading"`, `{"from": "heading", "select": "h3"}` | the text of the first heading (or match) |
| `text` | `{"from": "text", "select": ".lead"}` | the text of the first match (`p` by default) |
| `markdown` / `html` | `{"from": "markdown", "exclude": "h2"}` | the inside as Markdown / clean HTML |
| `list` | `{"from": "list", "select": "li"}` | the Markdown of every match |
| `link` / `links` | `{"from": "link", "select": ".btn"}` | `{href, text}` (with the link rules' `target`, `rel`) |
| `image` / `images` | `"image"` | `{src, alt}` (with `width`, `height` when known) |
| `attr` | `{"from": "attr", "name": "data-kind"}` | an attribute's value |
| `hasClass` | `{"from": "hasClass", "name": "featured"}` | true or false |
| `qa` | `{"from": "qa", "question": "h3", "trimNumber": true}` | `[{question, answer}]` |
| `items` | `{"from": "items", "select": "li", "fields": {"title": "heading"}}` | a list of objects |
| `blocks` | `{"from": "blocks", "exclude": "h2"}` | converted items (see "Nested components in props") |
| `pick` | `{"from": "pick", "cases": [{"when": {"has": "img"}, "value": "with-picture"}]}` | a value by what is inside |
| `slug`, `counter`, `toc` | `"counter"`, `{"from": "toc", "levels": [2]}` | computed (see "Computed props") |

### Selectors

Everywhere a rule takes a selector (`select`, `exclude`, `question`, and `match.selector`), it reads a small subset of CSS:

| Write | It finds |
|---|---|
| `p`, `.note`, `p.note.wide`, `*` | a tag, a class, several classes (all needed), any element |
| `a[href]` | an element that has the attribute |
| `a[target=_blank]`, `a[href="/x/"]` | an attribute that equals the value (quotes are optional) |
| `a[rel~=nofollow]` | the value is one of the words in the attribute |
| `a[href^=https]`, `a[href$=".pdf"]`, `a[href*=example]` | it starts with, ends with, or holds the text |
| `li:first-child`, `li:last-child` | the first or the last element inside its parent |
| `.wp-block-button a` | an `a` anywhere inside `.wp-block-button` |
| `.wp-block-buttons > .wp-block-button` | directly inside (one level) |
| `> li` | directly inside the block the rule reads (the first level) |
| `h2, h3` | either one |

```json
{ "match": { "selector": "div.wp-block-buttons .wp-block-button.is-style-outline" },
  "component": "Button",
  "props": {
    "label": { "from": "text", "select": ".wp-block-button a" },
    "link":  { "from": "link", "select": ".wp-block-button a[href]" },
    "kind":  { "from": "attr", "select": "a[data-kind]", "name": "data-kind" },
    "note":  { "from": "markdown", "exclude": ".wp-block-button, p:last-child" } } }
```

- A selector is read inside the block the rule matched. The block itself counts as the first level, so
  `.wp-block-button a` works when the rule matched a `.wp-block-button`. The block is never a result, and what stands
  above it is not looked at.
- `match` can be a `selector` as well as classes: `{"match": {"selector": "section.cards > table"}}` matches a table
  that has no class at all. It is matched on the old page as it was read, before anything is changed. It stands alone
  (put the tag and the classes in the selector). The first rule that matches and finds what it requires is used, as
  with classes.
- A source that finds several things (`list`, `links`, `images`, `items`, `qa`) takes the outermost match: a match
  inside another match is part of that one.
- Anything else is refused when the file is read, with the part named: `#id`, `+`, `~`, `:not()`, `:nth-child()`, a
  pseudo-element, `[a|=b]`, and a flag such as `[a=b i]`. A selector is at most 300 characters, 20 alternatives and
  30 parts in all.
- It is cheap on any page: a selector is read in one pass, and the page is walked once, so a page of a million
  elements costs the same per element as a small one. The tests run it on hostile pages.

### Computed props

Some values are not in the old HTML but the new page needs them: a heading's id, a number, a table of contents.
Three sources compute them (tests: `import-computed.test.mjs`):

```json
{ "match": "ez-toc", "component": "Toc", "props": {
    "title": { "from": "text" },
    "items": { "from": "toc", "levels": [2, 3], "href": true } } },
{ "match": "ex-step", "component": "Step", "props": {
    "n":  "counter",
    "id": { "from": "slug", "select": "h3" },
    "text": "markdown" } },
{ "match": "ex-steps", "component": "Steps", "props": {
    "items": { "from": "items", "select": "li", "fields": { "n": "counter", "text": "markdown" } } } }
```

- **slug** `{"from": "slug", "select"?, "of"?, "unique"?}`: the id the text of an element gives as a heading, "Why we
  ask?" is `why-we-ask`. `select` says the element (the first heading when it is left out); `of` takes the text from
  another source instead (`{"from": "attr", "name": "data-title"}`); not both. It is made with
  `@markstage/core/headings`, which uses github-slugger, the package Astro gives heading ids with, so it is the id the
  same text gets on the site. A repeat on the page gets `-1`, `-2` as headings do; `"unique": false` gives the plain
  slug each time. Nothing found is no value (and `required` works).
- **counter** `{"from": "counter", "scope"?, "start"?, "step"?, "name"?}`: a number that counts up each time it is read.
  `scope` says what it counts: `"block"` the items of one `items` list (it starts again at the next list; the default
  inside `items`), `"rule"` the wrappers this rule reads on the page (the default for a rule's own props), `"page"`
  one count for the whole page, shared by every rule that asks for it (`name` keeps several page counters apart).
  `start` is 1 and `step` is 1 unless given. A rule that is not used after all (it found nothing it requires) gives
  its numbers back.
- **toc** `{"from": "toc", "levels"?, "nested"?, "href"?, "max"?}`: the page's headings, for a table-of-contents
  component, as `[{text, id, depth}]` (`href: true` adds `"#id"`; `nested: true` puts the deeper headings that
  follow a heading in its `children`). `levels` is `[2, 3]` unless given. The headings are the ones the finished MDX
  has (also inside components' children, in quotes and in lists), with the ids Astro gives them, one slugger for the
  page in the order they stand, so `#id` finds the heading. For a JSON page they are the headings of the text between
  the sections. At most `max` headings (200 unless given, 1000 at most; the rest are left out and noted). It goes in a rule's props, not
  inside `items`, and cannot be `required`. The old table of contents' own words are not reported as lost: it is
  made again.

### Variants: a rule that looks inside

The same old class can be several things: a card with a picture, an outline card, a note that starts with "Note:".
Three ways to choose from what is inside the block (tests: `import-when.test.mjs`). The conditions are data, never code:

```json
{ "match": "ex-card", "component": "Card",
  "props": { "title": { "from": "heading", "required": true },
             "variant": { "from": "pick", "default": "plain", "cases": [
                { "when": { "has": "img" }, "value": "with-picture" },
                { "when": { "class": "is-style-outline" }, "value": "outline" } ] } },
  "variants": [ { "when": { "has": "table" }, "component": "DataCard", "props": { "rows": { "from": "list", "select": "tr" } } } ] },
{ "match": "ex-box", "component": "Note", "when": { "text": { "startsWith": "Note:" } }, "children": { "from": "markdown" } }
```

- **`when` on a rule**: the rule is used only when the condition holds; when it does not, the next rule is tried
  (silently: a rule that is not for this block is not a problem). It works on component, section, `drop` and `keep`
  rules, and with `match.selector`. Put the more particular rules first.
- **`variants` on a rule**: a list of `{when, component?, props?, children?}` (a section rule: `{when, section?, props?}`).
  The first whose condition holds is used: its `component` (or `section`) replaces the rule's, its `props` are added to
  the rule's (a prop with the same name replaces it), its `children` replace the rule's. `required` and the check for
  lost words apply to the result.
- **`pick`, a prop's source** `{"from": "pick", "cases": [{when, value}], "default"?}`: the `value` (text, a number or
  true/false) of the first case that holds, else `default`, else nothing. Inside `items` each item is judged by itself.

The conditions, in one object (all of them must hold) or a list of objects (any one):

| Condition | Holds when |
|---|---|
| `{"has": "img"}` / `{"lacks": ".btn"}` | the block holds a match of the selector / holds none |
| `{"class": "is-style-outline"}` | the block has the class (a list: all of them) |
| `{"text": {"startsWith": "Note:"}}` | the block's text starts with, `endsWith`, `contains` or `equals` the words |
| `{"text": {"in": ".title", "contains": "new", "ignoreCase": true}}` | the same for the text of the first match of `in` |
| `{"attr": {"name": "data-kind", "equals": "wide"}}` | an attribute of the block, with the same tests as text |
| `{"count": {"select": "li", "min": 3, "max": 8}}` | the number of matches is within the bounds |

Words are compared as they are, not as patterns: no regular expression is taken, so a rules file can never make an
import slow, and a pattern such as `^Note:` is written `{"startsWith": "Note:"}`. A condition that is not right is
refused when the file is read, with the place named.

### Nested components in props

Some old blocks hold other blocks a rule makes: a comparison table whose cells hold tick marks and logos, a tab panel
with a quote inside, a row of buttons. A prop with the source `blocks` holds the old block's inside **converted**, as a
list of items in the order they stood (tests: `import-blocks.test.mjs`):

```json
{ "rules": [
    { "match": "ex-yes", "component": "Mark", "props": { "kind": { "value": "yes" } } },
    { "match": "ex-logo", "component": "Logo", "props": { "image": "image" } },
    { "match": "ex-compare", "component": "Compare", "props": {
        "head": { "from": "list", "select": "th" },
        "rows": { "from": "items", "select": "tbody tr", "fields": {
          "cells": { "from": "items", "select": "> td", "fields": { "content": { "from": "blocks" } } } } } } } ] }
```

gives

```mdx
<Compare head={["Plan","Export"]} rows={[{"cells":[{"content":[{"component":"Logo","props":{"image":{"src":"/media/a.png","alt":"Plan A"}}},{"markdown":"Plan A"}]},{"content":[{"component":"Mark","props":{"kind":"yes"}}]}]}]} />
```

- Each item is `{"component": "Mark", "props": {…}}` (with `"children"` when the rule has them) for what a rule makes,
  or `{"markdown": "…"}` for the words between. In a JSON page a section rule makes `{"discriminant", "value"}`.
- Without `select`, it is the block's own inside; with `select`, one list of every match, in order. For one list per
  cell, row or tab, put `blocks` in the `fields` of an `items` source, as above.
- Inside, every rule applies as it does on the page: `drop` leaves an element out (noted), `keep` keeps its Markdown, a
  rule whose `required` prop finds nothing is not used (noted) and the element comes in as Markdown. An element no rule
  takes but that holds one is looked into, so the components come out by themselves.
- `exclude` leaves parts out first (the block's heading, when another prop holds it).
- It is **data only**: the list is written as one JSON value in the prop (`rows={[…]}`), never as code, so nothing an
  old page says can run. The site's component draws the items (a `switch` on `component`); the nested components get no
  import line of their own in the MDX file, because the MDX does not use them directly.
- A table of contents cannot be made inside it (it has no page to read headings from): that prop is left out and noted.
- The editor shows a list whose items hold lists read-only (docs/MDX.md "Lists and groups"); change it in Source mode
  or with the rules and a new import.

### Link rules

`links` in a rules file says what happens to each link of the old text (tests: `import-links.test.mjs`). A file may hold
only `links`, with no `rules`:

```json
{ "links": {
    "origins": ["https://www.example.com", "https://example.com"],
    "internal": { "tracking": "strip", "rewrite": true, "path": true, "target": false, "rel": false },
    "external": { "tracking": "keep", "target": "_blank", "rel": "noopener noreferrer" },
    "trackingParams": ["ref"] } }
```

- **Internal or external** is decided by the address's origin: one of `origins` is the site's own (list every way the
  site was reached, with and without `www`). Without `origins`, the origin of the address the text came from is the
  site's. `mailto:`, `tel:` and `#anchor` links are neither and stay as they are.
- **tracking**: `"strip"` takes tracking query parameters off (`utm_*`, `gclid`, `fbclid`, `msclkid`, `mc_cid`, `_ga`,
  `_hsenc` and the like, and the names in `trackingParams`); `"keep"` (the default) leaves the address alone. The other
  parameters and the `#part` stay.
- **target**: `"_blank"` or `"_self"` sets it, `false` (the default) writes none, `"keep"` keeps the old link's own if it
  was one of those two. **rel**: words such as `"noopener noreferrer"` (from `noopener`, `noreferrer`, `nofollow`,
  `sponsored`, `ugc`, `external` and the other usual ones), `false` for none, or `"keep"` for the old link's known words.
- **rewrite** (internal, on by default): an old address the site has moved is written as its new path. The server's
  import already does this with its moved-address map (the pages it imports and the redirects store); the converter on
  its own takes the redirects store's text or a map (below). **path** (internal, on by default): the link is written as
  a path of the site (`/about/`), not a full address.
- **Where target and rel go.** A Markdown link (`[words](/about/)`) has no place for them: the site's own Markdown
  setup adds them (for example a rehype plugin for outside links). They are written where a link carries them: a `link`
  or `links` prop (`{"href", "text", "target", "rel"}`) and the HTML of an `html` source or an HTML section.
- Every check is a single pass over one address, so a page of many links, or a link with a very long address, costs
  little (a timing test covers it).

### Pictures in the converter

The server's import brings every picture of the old site into the media library. The converter used on its own (below)
does the same when it is asked to (tests: `import-pictures.test.mjs`):

- **Off by default.** A picture keeps its address. Its width and height, when the old `<img>` says them, go into an
  `image` or `images` prop (`{"src", "alt", "width", "height"}`).
- **`download: true`** (or any `media` given): each picture on the old site's own host (the host of `base`, with and
  without `www`, plus `hosts`; `"*"` for any) is fetched through the server's own guard, the one the import and the
  Library use: public addresses only, the usual ports, at most `maxBytes` (10 MB) and `timeoutMs` (15 s) each, at most
  500 pictures a run. Its kind is told from its bytes; an SVG is cleaned as an upload is (docs/SECURITY.md "SVG
  pictures"); anything that is not a JPEG, PNG, GIF, WebP, AVIF or SVG keeps its address, with a note.
- It is written under the site's media folder (`dir`), in this month's folder (`2026/12`), or with **`keepPaths: true`**
  in the old upload folder (`/wp-content/uploads/2024/05/` keeps `2024/05`), as `media: {keepPaths: true}` does in the
  server's import. The text points at `publicPath` + the file's place (`/media/2024/05/team.png`).
- **Same bytes, one file.** A picture whose bytes are already in the folder (an earlier run, another address of the
  same file) is not written again: the text points at the file that is there.
- **Width and height** come from the file when it was brought in, else from the old `<img>`'s attributes, and are
  written in `image` props and on the `<img>` of HTML sections. A Markdown picture (`![alt](src)`) has no place for them;
  `pictures` in the answer lists each one with its size.
- A picture that cannot be fetched, is too big or is on another site keeps its address, and a note says why.

### The converter on its own

A site that converts its old HTML with its own script (an agent moving a few articles, a migration run page by page)
uses the same converter as the server, with no server running:

```js
import fs from 'node:fs';
import { convertHtml, pictureStore } from '@markstage/server/convert';

const rules = JSON.parse(fs.readFileSync('migration/rules.json', 'utf8'));
const media = pictureStore({ dir: 'public/media', publicPath: '/media', base: 'https://old.example.com', keepPaths: true });
const { markdown, notes, pictures } = await convertHtml(html, {
  base: 'https://old.example.com/blog/a-post/', mdx: true, rules, media,
  redirects: fs.readFileSync('src/site/redirects.json', 'utf8'),   // or moved: {'/old/': '/new/'}, or moved: (path) => …
});
```

- `rules` is the rules file's JSON (text or object), checked as the server checks it. `sections: true` makes a JSON
  page's sections with the file's `sections.rest`.
- One `pictureStore` for a whole run: a picture used by many articles is fetched once.
- `notes` are the same notes the server's plan shows. Nothing is committed: the script writes the files it wants.

## Proof on a real site

On 2026-11-04 the WordPress importer ran on the export of a real business site: 148 posts and 17 pages written in
the block editor, with 1,513 tables, 1,264 FAQ toggles, 438 call-to-action boxes, code, quotes and a Rank Math SEO
plugin. The export was turned into the file Tools › Export writes and imported into a copy of examples/blog, with the
old site's uploads served from a local folder. The site itself is not named here, and nothing of it is in the
repository.

| | |
|---|---|
| Entries | 165 created, 0 failed (148 posts, 17 pages) |
| Images and files | 223 brought in, 0 missing |
| Old addresses | 594 paths sent to the new pages, 388 `?p=` / `?page_id=` / `?attachment_id=` links kept |
| Blocks we could not convert | 0 |
| Notes to review | 243 SVG pictures still on the old site, 149 JSON-LD blocks left out, 153 pictures without alt text, 4 links to pages that were not imported, 7 other things left out (3 Custom HTML blocks with a script or form, 2 styles, a form, an SVG drawing), 2 pictures on another site |
| Time | 7 s for the plan, 31 s for the run; the same import again: under 2 s, nothing changed, nothing fetched |

Five posts were checked by hand against their HTML: headings, lists, tables, links (to other posts and to places on
the same page), pictures, code, quotes, FAQ toggles, and the front matter (title, dates, author, categories, tags,
the search title and description). What it found was fixed, each with a test (`import-real-cases.test.mjs`): links to
a place on the same page, bold inside bold, FAQ questions, `[patterns]` in code taken as shortcodes, an author the
export does not list, and a plan that promised what the run then refused.

### A second site, through the REST API (2026-11-08)

A real healthcare software company's WordPress (WordPress on a CMS host, shown on a public one), read through its
REST API with an application password: posts, pages and seven custom post types, Rank Math, ACF fields, and a theme
whose sections are CSS classes. Only GET requests were sent, at most two at a time. The plan for the whole site, with
the sample rules and `publicUrl`:

| | |
|---|---|
| Kinds of content | 5 posts, 21 pages, 112 entries of 7 custom types (19, 36, 7, 25, 8, 11, 6); one more type with none |
| Entries | 134 to create, 4 left out by the target site's own check (an excerpt over 500 characters) |
| Images and files | 443 to bring in (711 in the library are not used) |
| Old addresses | 854 paths, 490 `?p=` / `?page_id=` links |
| Components | 869 made from the old patterns, of 20 kinds (Callout 260, CtaBand 120, CardGrid 100, CompanyProfile 92, Faq 77 …) |
| Notes | 2,208: 1,526 SVG pictures still on the old site; 416 from the rules (304 blocks with no rule yet, most of them in four section kinds; about 95 components that did not keep some old words); 216 left out of the HTML (119 JSON-LD, 51 style blocks, 25 SVG drawings, 10 forms, 10 Custom HTML blocks with a form or player); 15 links to blog posts outside the import; 12 shortcodes not converted; 19 pictures without alt text; 3 lists WordPress would not give for editing; 1 set of chat-assistant citation markers |
| Time | about 40 s for the plan |

One part (the 7 entries of one section, a page and its 6 case studies, under `only`) was then imported into a copy
of examples/blog in 54 s: 7 entries and 53 pictures in 5 changes. Each file keeps its real path, parses as MDX, and
has the Rank Math title, description, robots, share picture and canonical (on the public host) and its ACF layout.
Links to the part's own pages go to their new paths; links to other parts go to the public address. Planning it again
found all 7 unchanged and the 53 pictures already here.

What it does not show yet: the first export had no embeds (videos, maps), and its posts were the HTML WordPress shows, not
the block markup Tools › Export writes, which the fixtures cover. SVG pictures are brought in like any other picture, cleaned first (scripts, event handlers and outside addresses
are removed: docs/SECURITY.md "SVG pictures").

## The mapping

Each field goes to the key your collection uses, read from the site's own config: its title, date, author, tags and
excerpt roles (`fields`), its first image setting (the cover and its alt), a `categories` tags setting, and its
`seo` setting. A JSON collection takes the text as `body`, the old address in its `url` field, and mapped slices as
`sections`. The plan's "Where it goes" shows every key, and any can be changed (or left out) before planning again.

```json
{
  "types": { "post": "posts", "page": "pages", "product": null },
  "fields": { "posts": { "excerpt": "summary", "seoTitle": "seo.title", "categories": null } },
  "onCollision": "both",
  "drafts": "skip",
  "media": "used",
  "slices": { "hero": { "section": "hero", "fields": { "heading": "primary.heading", "image": "primary.image" } } },
  "permalink": { "post": "/blog/{slug}/" }
}
```

| Key | What |
|---|---|
| `types` | each kind of item to a collection id, or `null` to leave it out. Default: posts to `posts` (or the first Markdown collection with drafts), pages to `pages`, a Prismic type to the collection of its own name. |
| `fields` | per collection, each of `title`, `date`, `updated`, `author`, `tags`, `categories`, `excerpt`, `cover`, `coverAlt`, `seoTitle`, `seoDescription`, `seoRobots`, `seoImage`, `canonical`, `focusKeywords`, `body`, `url`, `sections`, any `acf.<name>` and any `meta.<key>` to a key (dotted for nested), or `null` |
| `publicUrl` | the address readers use, when WordPress runs on another host: links, canonicals and old addresses on the WordPress host are read as this one |
| `only` | paths (starting with `/`, at most 200): only the entries under them are planned; the rest are counted as outside |
| `ids` | `slug` (the default) or `path`: each id made from the whole old path, in a collection that keeps the path |
| `onCollision` | an address already taken: `both` (the new one gets `-2`), `skip` (the new one is left out) or `replace` (it is saved over what is there, through the editor's save: locks and checks hold) |
| `drafts` | drafts and private posts, for a collection without drafts: `skip` or `include` |
| `media` | `used` (the pictures the pages show and link to) or `all` (every file in the export); or `{which: 'used' \| 'all', keepPaths: true}`: a picture keeps its upload folder (`2024/05`), see "Media you already have" |
| `slices` | Prismic slice types to sections of a JSON collection: `{section, fields: {key: 'primary.x' or 'items'}}`; a heading alone becomes its words, other rich text Markdown, a picture `{src, alt}` |
| `permalink` | Ghost's old address pattern per kind: `{slug}`, `{year}`, `{month}`, `{day}` |

## Running it again

An import remembers what it made by the source's own ids (a WordPress post id, a Ghost id, a Prismic document id),
for that site. Running the same source again changes nothing and fetches nothing. A post changed at the source is
updated; a new one is added. A page someone changed in Markstage since is left alone and listed, never overwritten.

## The moved addresses

Every old address of a page, a picture and an author is sent on to its new one. Paths go to the site's redirects
hook (docs/API.md, "The redirects hook"), so they appear in Moved addresses and go live with the next publish. A
static host cannot match an address by its query, so WordPress's `?p=12`, `?page_id=3` and `?attachment_id=41` links
are kept in `markstage/import/<source>.json` in the site's repository, for the site (or its host's rules) to use; a
site with no redirects hook finds its paths there too. An address a page of the site already answers is never
redirected.

An old address goes to the address the entry has once written, not to a guess. The plan works that address out from the
entry as it will be saved: every mapped field (`meta.*` and `acf.*` too, so a topic or a date that builds the address is
counted), the id it gets (a taken one with its number), and the status, slug, author and date a new entry is given. The
links inside the texts and the `?p=` and `?page_id=` links use the same address, so the plan and the run give the same
answer. The run then sends each old address to the address the server reports for the written entry, and writes none for
an entry that did not come in, a picture that could not be fetched or an author that was not made. A link to an entry
that will not be there keeps the old address, and the review list says so.

From WordPress, the old feed `/feed/` goes to the site's own feed (the head kit's `/rss.xml`, HEAD-KIT.md "Feeds"),
so its readers keep getting new posts. When the site makes no feed, the review list says so instead.

## Safety

- **Only public addresses are read.** Every request (the API, each picture) goes through the server's SSRF guard:
  http and https only, ports 80 and 443, the address checked after DNS and again at every redirect, so loopback,
  private, link-local (169.254.169.254) and other reserved addresses are refused, never contacted (docs/SECURITY.md
  "Fetching from the web").
- **Limits.** An API answer at most 20 MB and 20 seconds, a whole read at most 64 MB and 5 minutes, 50 pages of 100
  per list; at most 5,000 entries and 5,000 files an import; an upload as big as the media import allows (64 MB by
  default, `library.importMaxBytes`); a picture as big as an upload (`media.maxBytes`), 15 seconds each.
- **Content types are checked.** An API answer must be JSON; a picture must say it is an image or a PDF, and then the
  upload's pipeline sniffs it, cleans an SVG and re-encodes the rest.
- **Nothing that runs comes in.** HTML is read into Markdown: scripts, styles, forms, frames and event attributes
  are dropped (and noted), links keep http(s), mailto, tel or relative addresses only.
- **A credential is used once.** An application password, a Content API key or a Prismic token is used for the one
  read the plan makes, sent only to the source's own address (a redirect elsewhere is asked without it), taken out
  of any error, and kept nowhere: not in the database, a log, the audit or the plan. On the command line it is read
  from a file or `MARKSTAGE_IMPORT_SECRET`, never an argument. Delete the application password at the source when
  the import is done.
- **The editor's rules.** Each entry is created or saved as the editor does it: your rights, links, raw HTML, locks,
  the site's own checks. Editors and up; each step is audited (`import.plan`, `import.run`, `entry.import`,
  `author.create`).

## From the command line

On the server itself, as an account named by `--as`, with the same plan and run (no upload limit):

```sh
markstage-server import wordpress ./example.WordPress.2024-05-10.xml --dry --as editor@example.com
markstage-server import wordpress ./example.WordPress.2024-05-10.xml --as editor@example.com
markstage-server import wordpress --url https://www.example.com --user editor --password-file ./app-password.txt --as editor@example.com
markstage-server import ghost ./example.ghost.2024-05-10.json --site-url https://blog.example.com --as editor@example.com
markstage-server import ghost --url https://blog.example.com --key-file ./content-key.txt --as editor@example.com
markstage-server import prismic --repo example-repo --token-file ./token.txt --routes ./routes.json --as editor@example.com
markstage-server import wordpress --url https://www.example.com --graphql --seo rankmath --user editor --password-file ./app-password.txt --as editor@example.com
```

Options: `--mapping <file.json>`, `--on-collision both|skip|replace`, `--drafts skip|include`, `--rules <file.json>`
(converter rules), `--public-url <address>`, `--only /a/,/b/` (one part of the site), `--dry` (the plan in words,
nothing written; the plan also opens in the Import screen at `#/import/<id>`).

## Tests

`packages/server/test/import-convert.test.mjs` (each converter), `import-wordpress.test.mjs` (the WXR plan, run,
second run, collisions, mapping), `import-sources.test.mjs` (Ghost's export and Content API, Prismic's recorded
answers, WordPress's REST API, the SSRF and credential checks), `import-cli.test.mjs`, `import-wp-types.test.mjs` (custom types, real paths, `context=edit` and its fallback,
ACF, Rank Math's head two at a time and GET only, `publicUrl`, `only`, path ids, an export's custom types and ACF
meta), `import-rules.test.mjs` (the converter rules, each output parsed as MDX), `import-sections.test.mjs` (section rules: a page as sections), `import-media-seo.test.mjs` (kept upload folders, files not stored twice, robots and focus keywords, other meta, PHP-serialized meta), `import-graphql.test.mjs` (WPGraphQL on recorded answers), `import-selectors.test.mjs`, `import-computed.test.mjs`,
`import-when.test.mjs`, `import-blocks.test.mjs` (nested components in props), `import-links.test.mjs` (link rules),
`import-pictures.test.mjs` (pictures in the converter, on a local stand-in for the old site), and
`e2e/import.e2e.mjs` (the Import screen on a copy of examples/blog with the WXR fixture).
