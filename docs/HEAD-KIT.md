# The head kit: Markdown for AI tools, feeds and tracking

What Markstage puts into every page's head and next to the pages, and the ready-made parts of its footer, set by the
site's owner in the editor (Site settings → Search & AI, Tracking, Footer). Design and reasons: [plans/2026-11-26-head-kit-design.md](plans/2026-11-26-head-kit-design.md).

## Turning it on

1. Add `head` to `markstage.config` (all keys optional, docs/CONFIG.md):

   ```js
   export default defineConfig({
     siteName: 'Example Co',
     siteUrl: 'https://www.example.com',
     head: { file: 'src/site/head.json', main: 'main' },
     // …collections
   });
   ```

2. Build as usual (`astro build`). The kit runs at the end of the build, over the pages in the output folder, so
   it covers every page: Markdown and MDX entries, pages built from JSON sections and the site's own pages. In
   `astro dev` and the Markstage preview it adds nothing.
3. The owner sets what it puts out in the editor: **Site settings → Search & AI**, **Site settings → Tracking** and
   **Site settings → Footer**.
   Until the settings file exists, the Markdown copies, the OKF bundle and llms.txt are on, with no feeds and no
   tracking. A settings file with a mistake stops the build and lists each problem in plain words.

A file the site already builds itself (its own `llms.txt` or `rss.xml`) is kept, and the build log says so, so a site
can move to the kit one part at a time. Pages marked `noindex`, the 404 page, redirect pages and paths listed under
"Pages to leave out" get no Markdown copy and are in no list. The page of an entry that is not live (protected by a password, a draft, or
scheduled for later) is left out altogether, even when it is still in the output folder when the kit runs (a site
that moves its protected pages to `dist-private/` after the build): it gets no copy, is in no list, and the kit does
not touch it.

Page addresses with letters outside ASCII work as a server expects: the page `/café/` gets the file `café.md`, and
every link to it is written encoded (`/caf%C3%A9.md`).

**Previews never track.** The Markstage server builds release previews, branch previews and the checks' work trees
with `MARKSTAGE_NO_TRACKING=1`, and the kit then writes no tracking loader, so a visit to a share link or to staging
never counts in the owner's analytics. Set the same variable in any other build that is not the live site. A page
that already loads one of the tools itself (a site moving over one part at a time) is named in the build log, since
each visit there would count twice.


## Markdown copies of every page

Every page the site builds gets a Markdown copy next to it, so an AI tool can read the page without the menus,
scripts and styles around it.

| Page | Its Markdown copy |
|---|---|
| `https://example.com/` | `https://example.com/index.md` |
| `https://example.com/posts/hello/` | `https://example.com/posts/hello.md` |
| `https://example.com/fr/a-propos/` | `https://example.com/fr/a-propos.md` |

A page under a language prefix such as `/fr/` is its own page, with its own copy.

Each copy starts the same way: the title, the page's address, then the description.

```markdown
# Hello, Example Co | Example Co blog

Canonical: https://example.com/posts/hello/

> How we write posts in Markdown.

## Why

We keep posts as plain files. **Nothing** is hidden.
```

Every page's `<head>` points to its copy, so a tool that knows the page finds it:

```html
<link rel="alternate" type="text/markdown" title="Markdown version of this page" href="https://example.com/posts/hello.md">
```

Turn it off with `"markdown": {"pages": false}` in the settings file. People find it through the footer's "Read as:
Human | Agent (Markdown)" ([FOOTER.md](FOOTER.md)).

### How a copy is made

The copy is made from the built page, not from the source file. A post written in Markdown, an MDX page with
components and a page built from JSON sections are all read the same way, with no code per site, and what an AI tool
reads is what a visitor sees.

- **The content** is the page's `<main>`. If the site's pages use another box, set `head.main` in
  `markstage.config` to one simple selector: a tag, `#id`, `.class`, `[attr]` or `[attr="value"]`, or a tag with
  those, such as `div#content` or `[data-content]`. With no match the copy uses `<body>` without its own header,
  footer, `<nav>` and `<aside>` (a header inside an `<article>` or `<section>` stays).
- **Left out always:** scripts, styles, forms and buttons, menus (`<nav>` and `role="navigation"`, `banner`,
  `contentinfo`, `search`), video, audio, SVG and dialogs.
- **Links and images are absolute** on the site's address, so a copy works wherever it is read. A link to a place on
  the same page (`#why`) becomes plain text, because a Markdown copy has no ids. Links that are not web, mail or phone
  addresses (such as `javascript:`) keep their words and lose the link.
- **An image without alt text is left out.** It is decoration, and a tool cannot use it.
- **`<details>` and `<summary>`** (a FAQ) become the question in bold, then the answer. A `<dl>` does the same with
  its terms.
- **An `<iframe>`** becomes a link to its address, named by its title (`[Product tour](https://video.example.org/...)`).
- **A card that is one big link** (a link around a heading and a paragraph) keeps the link on its heading, so the
  words are not run together.
- **Components** that leave custom elements (such as `<astro-island>`) or spans around blocks come out as separate
  paragraphs. Spans side by side are separate words.
- **Tables** keep their first row as the header, also when it uses `<td>` and no `<th>`. A line break or list in a
  cell becomes a space, so a row stays on one line.
- **The title is not said twice:** the page's first `<h1>` is dropped when it only repeats the `<title>`. With no
  `<title>`, the `<h1>` is the title.

### Leaving a part of a page out of the copy

Some parts of a page are for visitors only: a side card with a phone number, a row of share buttons, a "related links"
box. Put `data-md-skip` on the element. It is left out of the Markdown copy, the OKF bundle and `llms-full.txt`,
with everything inside it. The page itself is not changed.

```astro
<aside data-md-skip class="side-card">Call us on 555 0100</aside>
<div class="share" data-md-skip>...</div>
```

It works on any tag, also inside a list or a table (`<li data-md-skip>`, `<td data-md-skip>`). `data-md-skip="false"`
skips nothing.

An `<aside>` inside `<main>` is **not** left out by default. A callout, a tip or a note is often written as an
`<aside role="note">`, and its words belong in the copy. Mark the asides that are only decoration with `data-md-skip`.
(With no `<main>`, the copy still drops the page's own `<aside>` outside an `<article>` or `<section>`.)

### Pages left out

A page is not copied, listed in the OKF bundle or in `llms.txt` when it is:

- marked `noindex` (a `robots` or `googlebot` meta that says `noindex` or `none`),
- the 404 page,
- a redirect page (a `<meta http-equiv="refresh">`),
- a file that is not a page (no `<html>`, `<head>` or `<body>`, such as a search engine's verification file),
- or in `markdown.skip`: an exact path, or a prefix when it ends in `/*`.

```json
{ "markdown": { "skip": ["/press/", "/internal/*"] } }
```

`/press/` leaves out that page. `/internal/*` leaves out `/internal/` and everything under it. A private page is not
built into the output folder, so it is never seen here.

### Your own words

A site that wants other words in the copies (its own spelling, say) gives `head.transform` in `markstage.config`: a
module whose default export is run on every copy, and the OKF and `llms` files use its result too.

```js
// src/site/spelling.mjs
export default async (markdown, { path, lang }) => markdown.replace(/\bcolor\b/g, 'colour');
```

### A file the site already has

A copy is never written over a file that is already in the output folder. The build log lists those files, so a site
can move over one part at a time.


## The OKF bundle

The OKF bundle is the same pages in one folder an AI tool can walk without any HTML. Turn it off with
`"markdown": {"okf": false}`.

- `/okf/index.md` lists every page, under `# Concepts`, one line each: title, link and description.
- `/okf/<file>.md` holds one page: YAML front matter, then the page's Markdown.

```markdown
# Open Knowledge graph Example Co

An OKF v0.1 bundle generated from example.com

# Concepts

* [About](https://example.com/okf/about.md) - Who we are.
* [Hello, Example Co | Example Co blog](https://example.com/okf/posts-hello.md) - How we write posts in Markdown.
```

```markdown
---
title: "Hello, Example Co | Example Co blog"
url: "https://example.com/posts/hello/"
description: "How we write posts in Markdown."
lang: "en"
modified: "2026-11-03T10:00:00Z"
---

# Hello, Example Co | Example Co blog

Canonical: https://example.com/posts/hello/

## Why
...
```

`description`, `lang` and `modified` are written only when the page has them (`modified` comes from the page's
`article:modified_time` or the `dateModified` in its structured data). Strings are quoted, so a colon or a quote in a
title is safe.

### File names

The name is the page's path joined with `-`. The home page is `homepage`. The names are stable: the same site gives the
same names on every build.

| Page | File |
|---|---|
| `/` | `/okf/homepage.md` |
| `/about/` | `/okf/about.md` |
| `/posts/hello/` | `/okf/posts-hello.md` |
| `/fr/a-propos/` | `/okf/fr-a-propos.md` |

Two pages that would get the same name are numbered in path order: `/a-b/` is `a-b`, then `/a/b/` is `a-b-2`.
`index` is kept for the bundle's own index, so a page at `/index/` is `index-2`. Names are compared without regard to
case, because a Mac or Windows disk keeps `About.md` and `about.md` as one file.

### Links between pages

A link in a page to another page of the site is written to that page's OKF file, so a tool follows links from file to
file and never leaves the bundle. A fragment is dropped (the file is the whole page).

```markdown
[the guide](https://example.com/posts/hello/#why)   becomes   [the guide](https://example.com/okf/posts-hello.md)
```

A link to something that is not a page in the bundle (a PDF, an image, another site) stays as it is.


## llms.txt and llms-full.txt

`/llms.txt` follows [llmstxt.org](https://llmstxt.org): the site's name, one line about it, and a link to every page's
Markdown copy. `/llms-full.txt` has the Markdown of every page in one file. Turn them off with
`"markdown": {"llms": false}`.

```markdown
# Example Co

> Plan, track and ship work together.

## Pages

- [Example Co - Project tracking for small teams](https://example.com/index.md): Plan, track and ship work together.
- [About](https://example.com/about.md): Who we are.
- [Hello, Example Co | Example Co blog](https://example.com/posts/hello.md): How we write posts in Markdown.

## Optional

- [All pages in one file](https://example.com/llms-full.txt)
```

- The name is `siteName` in `markstage.config`. The line under it is the home page's description (or, with none,
  "The pages of Example Co as Markdown, for AI tools.").
- Pages are listed in path order, the home page first, with the same pages as the Markdown copies (see "Pages left
  out" above).
- A page with no description has no `: ...` after its link.
- When the site makes no Markdown copies (`"pages": false`), each link goes to the page's own address instead, so
  nothing in the file points at a copy that is not there.

`/llms-full.txt` is each page's Markdown, one after another, with a line `---` between them. Each starts with its
title and `Canonical:` address, so a tool can tell where a page begins.


## Feeds

A site with dated pages gets an RSS feed without setting anything. `feeds` in the settings file (Site settings →
Search & AI) says which feeds the build writes:

| `feeds` | The feeds |
|---|---|
| left out, or `[]` | **Automatic**: one feed at `/rss.xml` of every dated collection, newest first, at most 50, titled with `siteName`. A site with no dated collection gets none |
| `false` | None at all |
| a list | Exactly those, and no automatic one |

A collection is **dated** when its config names its date field (`fields: {date: 'publishedAt'}`) or has a date setting
(`{type: 'date', key: 'date'}`), and it has a `url`: posts, news, case studies. A collection of plain pages has
neither, so it is not in the feed; `fields: {date: null}` keeps a collection out. `[]` counts as left out because it
was the old default: a file that has it gets the automatic feed too. To have no feed, write `false`.

If the site builds its own feed (an `.xml` file at the top of the output folder that is RSS or Atom, such as one from
`@astrojs/rss`), the automatic one is left out, so the site never has two. When a site with dated collections makes no
feed at all (`feeds: false`, or no `head` in `markstage.config`) and builds none of its own, the build log says so in
plain words.

Each feed you list has an `id`, a `title`, a `path` ending in `.xml`, the `collections` it lists, an optional
`description` and a `limit` (1 to 500, default 50).

```json
{
  "feeds": [
    { "id": "blog", "title": "Example Co blog", "description": "News from Example Co", "path": "/rss.xml", "collections": ["posts"], "limit": 20 }
  ]
}
```

The build writes `/rss.xml` (RSS 2.0) from the entry files, not from the built pages, and puts
`<link rel="alternate" type="application/rss+xml">` in the head of every page.

What goes in:

- **Live entries only.** The same rule the site uses: not a draft, not protected, not scheduled for later. A preview
  build (`MARKSTAGE_PREVIEW=1`) lists every entry, as the site does.
- **Newest first** by the collection's date field, at most `limit`. An entry with no readable date goes last.
- **An entry with no page is left out.** The link comes from the collection's `url`.
- **Many collections in one feed** are merged and sorted together.

What an item has:

| Tag | From |
|---|---|
| `title` | the title field (the file name when it is empty) |
| `link` and `guid` | the collection's `url` on `siteUrl` |
| `pubDate` | the date field, as an RFC 822 date in GMT |
| `description` | the excerpt field (left out when empty) |
| `category` | each tag, once |
| `dc:creator` | the author, then the co-authors, by name from their author files (left out when the site keeps no author files or the author is not one of them) |

The channel has the feed's title, the home page, the description (the feed's own, else the site name), an
`atom:link rel="self"` to the feed, and `lastBuildDate` from the newest item. Text is escaped, and characters XML does
not allow are dropped. The same entries give the same file: nothing depends on the clock.

If the site builds a file at the feed's path itself, the kit keeps it and says so in the build log.


## Tracking

The owner types an ID per tool in Site settings → Tracking. Markstage writes one small inline script from the IDs
(`<script data-markstage-head>`, last in `<head>`). No pasted code runs. Each ID is checked against its tool's pattern
when it is saved and again when the page is written, so a value that does not fit never reaches a page.

| Tool | Setting | Example | What it loads |
|---|---|---|---|
| Google Tag Manager | `gtm` | `GTM-ABC1234` | `gtm.js` from googletagmanager.com, plus a `<noscript>` frame right after `<body>` |
| Google Analytics 4 | `ga4` | `G-ABC123DEF4` | the gtag snippet and `gtag/js` from googletagmanager.com |
| Google Ads | `ads` | `AW-123456789` | the same gtag, configured for the Ads account (loaded once when GA4 is there too), and the conversion below |
| Ahrefs Web Analytics | `ahrefs` | the `data-key` from Ahrefs | `analytics.js` from analytics.ahrefs.com |
| Skald Analytics | `skald` | `www.example.com` | `skald.js` from app.skaldanalytics.com |
| Plausible Analytics | `plausible` | `example.com` | `script.js` from plausible.io |

When it starts:

- **Only on a page the visitor sees.** A page the browser prerenders (on a hover, say) waits for `prerenderingchange`.
  A page nobody opened is never counted.
- **Ahrefs, Skald, Plausible and GA4 start at once**, as async scripts. Each script reads its ID from its own tag, so
  the loader sets the attribute before it adds the script.
- **Tag Manager waits for the first interaction by default** (`gtmLoad: "first-interaction"`): the first pointer
  press, key press, scroll or touch, or 3.5 s after the page has loaded when the browser is idle, whichever comes
  first. Set `gtmLoad: "at-once"` to start it with the others.
- **Leave `ga4` empty when Google Analytics already runs inside your Tag Manager container**, or each visit counts
  twice.
- **Nothing runs in `astro dev`.** The loader is written by the build only.
- **Previews never track.** A build the Markstage server makes for a preview, a release preview or the checks
  (`MARKSTAGE_PREVIEW` or `MARKSTAGE_NO_TRACKING`) has no loader at all, so a conversion is never counted there either.

### A Google Ads conversion

To count a conversion when a visitor reaches a page (the thank-you page after a form, say), give the Ads ID, the
conversion's label and the pages it counts on, in **Site settings → Tracking → Google Ads conversion**:

```json
{ "tracking": { "ads": "AW-123456789", "adsLabel": "AbC-D_efG-h12", "adsPages": ["/thank-you/", "/booked/"] } }
```

The label is the part after the slash in Google's `send_to` (Google Ads → Goals → Conversions → the conversion → Tag
setup). On those pages (the same path with or without its last slash) the loader sends
`gtag('event', 'conversion', {send_to: 'AW-123456789/AbC-D_efG-h12'})`; on every other page it only configures the tag.
A label needs its pages and the Ads ID, and at most 20 pages are named; each is a path that starts with `/`. Like the
IDs, the label and pages are checked when saved and again when the page is written. A page's policy must also allow
the addresses Google lists for an Ads conversion
([Google's CSP guide](https://developers.google.com/tag-platform/security/guides/csp)): scripts from
`www.googleadservices.com` and `www.google.com`, requests and pictures to those and to `googleads.g.doubleclick.net`,
`pagead2.googlesyndication.com` (and `ad.doubleclick.net` for requests); frames only from `www.googletagmanager.com`.
The kit adds them to a page's own CSP `<meta>` with the others. Turning on Google Ads adds `www.google.com` to
`script-src`, which weakens the site's policy (any script Google serves from there may run), but Google requires it.
Google also names `www.google.<country>` addresses (`www.google.ca`, `www.google.co.uk`…), which no list can hold in
full: a strict policy blocks a request to one of them, so a site whose visitors are mostly in one country adds that
address to its own policy.

The `<noscript>` frame (for visitors without JavaScript) has no `style` attribute: it uses `hidden` and a width and
height of 0, so a strict policy has nothing to object to. The loader and the frame pass the CSP check
(`cspHashes`) with no problems.


## Sitemap and robots.txt

Two files search engines read first, written by the build and switched on in **Site settings → Search & AI → Sitemap and
robots.txt**. Both are off until the owner turns them on, so a site that builds its own keeps working; a file the site
already builds itself (`sitemap.xml`, `robots.txt`) is always kept, and the build log says so.

```json
{
  "sitemap": { "enabled": true, "images": false },
  "robots": { "enabled": true, "blockAi": ["gptbot", "ccbot"], "disallow": ["/private/"] }
}
```

**`/sitemap.xml`** lists exactly the pages the kit already treats as indexable: live (a page of an entry that is
protected, a draft or scheduled for later is never listed), not `noindex`, not the 404 page, not a redirect page, and its
own canonical address (a page whose canonical is another page is left out). Page paths stay decoded in the kit and the
addresses are written encoded (`/caf%C3%A9/`). Each address gets:

- **`lastmod`** from the page's own `modified` date (its `article:modified_time`, or the `dateModified` in its structured
  data). A page with no date has no `lastmod`: it is never invented.
- **`hreflang` alternates** (with `x-default`), from the `<link rel="alternate" hreflang>` links in the page's head (what
  `<Head>` writes from `locales`) or, for a page whose head has none, from `locales` in `markstage.config`. A set is written
  only when every address in it is a listed page and lists the page back, with the same set on each, as search engines
  require.
- **Pictures** (with `images`): the page's share picture and the pictures with alt text in its content, at most 1,000
  a page.

More than 50,000 addresses go in `/sitemap-1.xml`, `/sitemap-2.xml`, … with `/sitemap.xml` as their index.

**`/robots.txt`** says every crawler may read everything (`User-agent: *`, `Allow: /`), or keeps them out of the paths in
`disallow`, then one block per AI crawler in `blockAi`, then the `Sitemap:` line when the sitemap is on. The editor lists the
crawlers by who runs them and what they do (`gptbot`, `oai-searchbot`, `chatgpt-user`, `claudebot`, `claude-searchbot`,
`claude-user`, `google-extended`, `perplexitybot`, `perplexity-user`, `applebot-extended`, `ccbot`, `bytespider`,
`meta-externalagent`). Asking a crawler to stay out is a request, not a lock, and a search engine's own crawler is not
affected by an AI crawler's line. Do not list a page you want out of search results in `disallow`: a crawler that cannot
read the page never sees its `noindex`.

With the sitemap on, every page's head also gets `<link rel="sitemap" type="application/xml" href="/sitemap.xml">`.


## Social: the site-wide defaults of every page's head

The `social` part of the settings file holds what a page's head takes from the site when the page says nothing itself.
The owner sets it in **Site settings → Search & AI → Social**. Every key is optional.

```json
{
  "social": {
    "siteName": "Example Co",
    "locale": "en-US",
    "twitterCard": "summary_large_image",
    "twitterSite": "@exampleco",
    "image": "/share.png",
    "imageAlt": "The Example Co logo on a lime background",
    "icons": { "favicon": "/favicon.svg", "appleTouchIcon": "/apple-touch-icon.png" }
  }
}
```

| Key | What it is for | Default |
|---|---|---|
| `siteName` | `og:site_name`, the site's name on a shared link | `siteName` in `markstage.config` |
| `locale` | the page language: `<html lang>` and `og:locale` (`en-US` is written `en_US` in the card) | none |
| `twitterCard` | `summary_large_image` (a big picture above the title) or `summary` (a small square one) | `summary_large_image` |
| `twitterSite` | the site's account on X, written with its `@` | none |
| `image` | the share picture a page without its own gets (`og:image`, `twitter:image`) | none |
| `imageAlt` | what the default share picture shows, in a few words (`og:image:alt`, `twitter:image:alt`); a page that shows its own picture keeps its own alt. Empty: the page's title | none |
| `icons.favicon`, `icons.appleTouchIcon` | the tab icon and the phone home-screen icon | none |
| `iconUrls` | `absolute` writes the two icon links as full addresses; `relative` writes them as site paths (`/favicon.svg`), so a preview or staging host serves its own icons instead of pointing at the live site. Set in the file (the form keeps it) | `absolute` |

`image` and the icons are a path on the site (starts with one `/`) or a full `https://` address. The checks are
`readHead` in `@markstage/core/head`, the same for the build, the server and the editor, so a wrong value is refused
in plain words under its field and by a build that reads a hand-edited file. A page's own social card (its share
title, description and picture, from the `social` setting of its collection) always comes before these.

`"iconUrls": "relative"` changes only the two icon links. An icon given as a full address on the site's own host is cut
to its path (`https://www.example.com/touch.png?v=2` becomes `/touch.png?v=2`); an icon on another host stays a full
address. The canonical, `og:image`, `twitter:image` and the structured data stay absolute.

A page of a JSON collection (a landing page made of sections) can have its own card too: name the `seo` and `social`
settings of the collection in `markstage.config` (docs/CONFIG.md "Page settings of a JSON collection") and the page
gets a **Search and sharing** button above its sections, with the Google result and the card preview.


## Organization: who the site belongs to

The `organization` part of the settings file is the company behind the site, written into every page's structured data
(JSON-LD) as one Organization with the same `@id` on every page, so search engines see one company. The owner sets it in
**Site settings → Search & AI → Organization**. Every key is optional; with none, the site's name from
`markstage.config` is the organization's name.

```json
{
  "organization": {
    "name": "Example Co",
    "legalName": "Example Co Ltd.",
    "logo": "/logo.png",
    "image": "/team.jpg",
    "description": "Plan, track and ship work together.",
    "slogan": "Ship it together.",
    "email": "hello@example.com",
    "phone": "+1 555 010 0100",
    "address": { "streetAddress": "1 Main Street", "addressLocality": "Toronto", "addressRegion": "ON", "postalCode": "M5V 2T6", "telephone": "+1 555 010 0177" },
    "country": "CA",
    "foundingYear": 2019,
    "numberOfEmployees": "11-50",
    "founder": ["Sam Example", "Kim Example"],
    "areaServed": ["CA", "US", "Greater Toronto Area"],
    "sameAs": ["https://www.linkedin.com/company/example", "https://x.com/exampleco"],
    "contactPoint": [
      { "contactType": "sales", "telephone": "+1 555 010 0101", "areaServed": ["CA", "US"], "availableLanguage": ["English", "French"] },
      { "contactType": "customer support", "email": "help@example.com", "url": "/support/" }
    ],
    "location": [
      { "name": "Toronto office", "address": { "streetAddress": "1 Main Street", "addressLocality": "Toronto", "addressCountry": "CA" }, "telephone": "+1 555 010 0100" }
    ],
    "hasOfferCatalog": {
      "name": "Our services",
      "items": [{ "name": "SEO audit", "description": "A full review of your site.", "url": "/services/seo-audit/", "price": 499, "priceCurrency": "CAD" }]
    }
  }
}
```

| Key | What it is | Written as |
|---|---|---|
| `name`, `legalName`, `description`, `slogan` | text | `name`, `legalName`, `description`, `slogan` |
| `logo`, `image` | a path on the site or a full address | an `ImageObject` (`logo`, `image`) |
| `email`, `phone` | public contacts | `email`, `telephone` (and the default support contact, below) |
| `address` | the street as plain text (as it always was), or an object with `streetAddress`, `addressLocality`, `addressRegion`, `postalCode`, `addressCountry`, `telephone` (the phone that rings at that address; **Phone at this address** in the editor) | a `PostalAddress`, its `telephone` inside it |
| `country` | two letters; the address's country when the address object has none | `addressCountry` |
| `foundingYear` | four digits | `foundingDate` |
| `numberOfEmployees` | a whole number (`25`) or a range (`"11-50"`) | a `QuantitativeValue` (`value`, or `minValue` and `maxValue`) |
| `founder` | a name, or a list of names | one `Person` each |
| `areaServed` | a place name or a country code, or a list | `areaServed` as places: a two-letter code is a `Country` (`{"@type": "Country", "name": "Canada", "identifier": "CA"}`), anything else a `Place` by its name |
| `sameAs` | the company's pages on other sites, one `https://` address each | `sameAs` |
| `contactPoint` | a list (at most 10) of `{contactType, telephone, email, url, areaServed, availableLanguage}`; `url` is the page to reach that contact on (a contact form, a booking page: a path on the site or a full address); a type and a phone, an email or a page are required | `ContactPoint`s (the page as a full address); their `areaServed` stays country codes, as search engines read a contact point's |
| `location` | a list (at most 30) of offices `{name, address, telephone}`; the address is required (text, or the parts of an address) | `Place`s with a `PostalAddress` |
| `hasOfferCatalog` | `{name, items: [{name, description, url, type, price, priceCurrency}]}` (at most 50 items); `type` is `Service` (default) or `Product`; a price needs its currency | an `OfferCatalog` of `Offer`s for those services (see "Services and offers") |

Each wrong value is refused in plain words, by the editor, the server and the build alike: a wrong part is named by its
place in the file (`organization.contactPoint.1.email`) and left out, and the rest is kept. In the editor, every key is
a field in **Search & AI → Organization**: contact points, offices and the catalog are lists of rows with **Add** and
**Remove**. The plain `address` text and the `country` setting keep working: a file with only those writes the same
node it always did.

**Contact points.** With no `contactPoint` list, the `email` and `phone` make one `customer support` contact. With a
list, the list is what is written, and the email and phone stay on the organization itself.

### When the site also writes the Organization itself

The Organization has one `@id` (`https://<site>/#organization`) on every page. If a page gives a node with that `@id`
too (`jsonLd={[…]}`, or a collection's `schema`), the two are **merged into one node**, never written twice, and
nothing the site wrote is lost to what the settings say:

1. A property only one of them has is kept.
2. Two objects (an address, a logo) are merged part by part, by these same rules.
3. Two lists of plain values (`sameAs`, a list of types) are joined, without repeats.
4. Two other lists (contact points, offices, offers) are not mixed: the **site's own list is used whole**, because a
   list written on purpose is the complete list, and mixing it with the generated one would repeat or contradict
   entries. So `phone` in the settings no longer replaces a richer `contactPoint` list the site wrote.
5. Anything else (a name, a description): the **later** node wins, and the site's own `jsonLd` is always the last.

The same rules merge any two nodes with one `@id` (`graphOf` in `@markstage/astro/seo/data`), at the place of the first.


## The head component

`<Head>` from `@markstage/astro/seo` writes everything a page's `<head>` needs for search engines and share cards, from
the entry's own fields, so a site no longer keeps its own `Seo.astro`:

```astro
---
import Head from '@markstage/astro/seo';
const post = await getEntry('posts', Astro.params.id);
---
<head>
  <meta charset="utf-8" />
  <Head collection="posts" entry={post} trail={[{ name: 'Home', path: '/' }, { name: post.data.title, path: Astro.url.pathname }]} />
</head>
```

It writes, in this order: the `<title>`, `description`, `robots`, `canonical`, the `hreflang` links, the icons, the
Open Graph tags (`og:site_name`, `og:locale` and one `og:locale:alternate` per other language, `og:type`, `og:title`,
`og:description`, `og:url`, `og:image` with its alt text, and for an article `article:published_time`,
`article:modified_time`, `article:author`, `article:section` and one `article:tag` per tag), the Twitter tags, and one
`<script type="application/ld+json">` graph.

**Where each value comes from.** A prop of `<Head>` wins; then the entry's field named by the collection's settings in
`markstage.config`; then the site's defaults (the `social` part above).

| Tag | Prop | The collection's field |
|---|---|---|
| title, description | `title`, `description` | its `seo` setting (`title`, `description`), then the collection's `title` and `excerpt` fields |
| social card title, description, picture | `card: {title, description, image}` | its `social` setting (`title`, `description`, `image`); an empty one is the search title or description, then the page's, then the site's default share picture (`social.image`) |
| robots | `robots` | the key named by `hreflang.robots` (default `seo.robots`); with none: `index, follow, max-image-preview:large` |
| canonical | `canonical` | the key named by `hreflang.canonical` (default `seo.canonical`); with none: the page's own address |
| picture and its alt | `image`, `imageAlt` | the collection's first `image` setting, with its `alt` and `altFallback` keys |
| dates | `published`, `modified` | see "Dates" below |
| tags | `tags` | the collection's `tags` field |
| author | `author` | the collection's `author` field: an author file (config `authors`) makes the Person, linked from the article and from `article:author`; any other text is the person's name |

- **The title** gets the site's name after it (`Hello | Example Co`), unless the title already says it or the page is the
  home page. `titleTemplate="%s"` writes the title alone.
- **The kind of page.** Every page has one page node, `<url>#webpage`, a `WebPage`. `webPageType` makes it another kind
  of page: `<Head webPageType="ContactPage" … />` (one of `WebPage`, `AboutPage`, `CollectionPage`, `ContactPage`,
  `ItemPage`, `ProfilePage`; anything else stops the build in words). For a whole collection, give its `schema` a page
  type (`schema: { type: 'CollectionPage' }`); for one entry, `typeField` (below). A page type in a collection's `schema`
  is written on that same `#webpage` node, never as a second page node, and `webPageType` on `<Head>` wins over it.
- **A picture** is a full address, a path on the site (`/share.png`) or a media path (`2026/cover.jpg`, served from the
  media folder only when `media.dir` is under `public/`). A site that builds its pictures (`src/assets`) gives the built
  address in `image`; a media path <Head> cannot place is left out and the site's default share picture is used.
- **Languages.** With `locales`, the page's language is the one its path belongs to, `hreflang` lists every copy and
  `x-default`, and `og:locale` is the copy's code (`en-CA` is written `en_CA`). A page marked noindex, or whose
  canonical is another address, writes no `hreflang`. Without `locales`, the page language of the `social` settings is
  used; `langOf(path)` from `@markstage/astro/seo/data` gives it for `<html lang>`.
- **Picture details.** For the picture a card shows, the build reads the file and writes `og:image:width`,
  `og:image:height`, `og:image:type` (`image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/avif`,
  `image/svg+xml`), `og:image:secure_url` (for an `https://` picture) and the size in the page's `primaryImageOfPage`.
  The file is found when the picture is a path under `public/` (`/share.png`), an address on the site itself
  (`https://www.example.com/share.png`) or a media path in a media folder (`media.dir`). A picture on another site, one the
  build makes later (`src/assets`, its `/_astro/...` address) or a missing file gets no size and no type, and nothing is
  guessed. The reader is small and has no dependency (`src/seo/image-info.mjs`). The alt text of the default share picture
  is `social.imageAlt`; a page's own picture takes the alt of its collection's image setting.
- **Dates.** Which field feeds which tag, first one that has a value wins:

  | Tag | Where it comes from |
  |---|---|
  | `article:published_time`, `datePublished` of the page | the `published` prop; the collection's `fields.published`; the `schema` mapping's `datePublished`; the collection's `fields.date` |
  | `article:modified_time`, the WebPage's `dateModified` | the `modified` prop; the collection's `fields.modified` (default key `modified`); the `schema` mapping's `dateModified`; else the published date |
  | the article's own `datePublished` and `dateModified` | what the `schema` mapping names (`datePublished: 'first'`), else nothing |

  A site whose only date field is called `modified` would otherwise show the same time twice. Give it a second key:
  `fields: { date: 'modified', published: 'firstPublished' }`, or map `datePublished` in `schema`.

  **A date with no time zone** (`2026-10-19T21:50:29`, `2026-10-19`, `Oct 19, 2026 9:50 PM`) is read as a clock time in
  `MARKSTAGE_TIME_ZONE` when that is set (an IANA name such as `America/Toronto`), and in UTC when it is not. It never
  depends on the zone of the laptop or server that builds the site, so the same entry gives the same tag everywhere:
  `2026-10-19T21:50:29` is `2026-10-19T21:50:29.000Z` with no zone set, and `2026-10-20T01:50:29.000Z` with
  `MARKSTAGE_TIME_ZONE=America/Toronto`. A date that names its zone (`...Z`, `...+05:30`) is exact. A day with no time
  is that day's midnight in the zone. A wrong zone name is reported once and UTC is used. The same reader is used by
  the feeds (`pubDate`), the sitemap's `lastmod`, the `VideoObject`'s `uploadDate` and every schema date
  (`@markstage/core/dates`: `parseDate`, `isoDate`). One thing it cannot fix: a `Date` object (for example from
  `z.coerce.date()` in an Astro content schema) is already a moment in time, read by Astro in the building
  machine's zone; keep such a field a string in the schema, or set `TZ` for the build.
- **Tracking is never here.** The head kit adds it after the build, and never in a preview (see "Tracking").
- The head kit runs after the build and adds its own `<link>`s beside these.

### Structured data from the fields

(Services and offers have their own part further down: "Services and offers".)

The graph holds the Organization (from the head settings), the site, the page, its breadcrumbs, and:

- **The collection's `schema`**: which schema.org type its pages are and which field fills each property. It is built
  at build time from the entry, so the headline can never differ from the title a reader sees.

  ```js
  { id: 'posts', /* … */
    schema: { type: 'BlogPosting', datePublished: 'date', dateModified: 'modified', image: 'cover.src',
              author: 'author', articleSection: 'categories[0]', keywords: 'tags', inLanguage: { value: 'en-US' } } }
  ```

  A property is a field's key (dotted, with `[n]` for a list item) or `{value: …}` for a fixed one. Dates become ISO
  dates, a picture becomes an `ImageObject`, `keywords` a text list. For an article type (`Article`, `BlogPosting`,
  `NewsArticle`, `TechArticle`) the headline, description, picture and language follow the page's own when the mapping
  does not name them, and the organization is the publisher. The config is checked when the site starts, in plain words.
  - **One entry with its own type.** `typeField` names a field whose value, when an entry sets it, is that entry's type
    instead of `type`: `schema: { type: 'WebPage', typeField: 'schemaType', datePublished: 'date' }`, and a list page of
    a pages collection that says `"schemaType": "Article"` is an Article (headline from the page, the organization as
    publisher and author, `mainEntityOfPage` as `{"@id": "<url>#webpage"}`, `og:type` `article`), exactly as if the whole
    collection were Articles. The value must be the mapping's own `type`, an article type, a service type
    (`Service`, `GovernmentService`, `FoodService`, `BroadcastService`, `FinancialProduct`) or a page type (`WebPage`,
    `AboutPage`, `CollectionPage`, `ContactPage`, `ItemPage`, `ProfilePage`); anything else stops the build with the
    page's address, the wrong value and the list. Empty or missing: the mapping's `type`. For the editor, give the
    field a `select` in the site's field schema, with the types as its options (`{type: 'select', label: 'Schema type',
    options: [{label: 'Article', value: 'Article'}, …]}`); Markstage adds no field of its own. A page type chosen this
    way sets the type of the page's own `#webpage` node (see "The kind of page" above).
- **Sections that say something**: a JSON page's `faq` section (`items` with `question` and `answer`) makes an
  `FAQPage`, a `video` section (`title`, `poster`, `uploadDate`, `embedUrl`) a `VideoObject`. A section with a
  part missing that Google requires makes nothing. `sections` and `sectionRules` props change which sections and keys.
  Honest scope: Google shows FAQ rich results for few sites; the markup is for meaning and AI answers, not a promise.
- **A section can opt out.** A section whose value says `structuredData: false` makes no node: a `faq` section that is
  only there for readers, or a `video` the site marks up itself. Only the exact value `false` switches it off. A site
  that names the key differently sets `head: { structuredDataKey: 'noSchema' }` in `markstage.config` (or passes the
  `structuredDataKey` prop to `<Head>`). Add the key to the section's own fields in the site's schema, so an editor can
  turn it off in the editor.
- **An FAQ in MDX.** An MDX article that writes its questions in a component
  (`<Faq items={[{ q: 'Is it free?', a: 'Yes.' }]} />`) makes an `FAQPage` too, when the collection names the component:

  ```js
  { id: 'guides', format: 'mdx', /* … */
    faq: { component: 'Faq', items: 'items', question: 'q', answer: 'a' } }
  ```

  `component` is the name the MDX uses; `items` is the prop that holds the list, and `question` and `answer` the keys of
  each item (the defaults are `items`, `question` and `answer`). A list of such objects names several components, and a
  key may be dotted (`data.rows`). `<Head collection="guides" entry={guide} />` reads the entry's MDX at build time (its
  `body` when the content entry has one, else the file in the collection's folder), finds every such component, also
  inside another component, and writes **one** `FAQPage` for the page, in the order written. Nothing is passed to
  `<Head>` twice, and the page's visible questions can never differ from the markup.
  - The list is read as **data**, the same way the editor reads it (`items={[{ ... }]}`, strings, numbers, lists and
    objects). A list that is code (`items={faqs}`, an imported value, a spread) cannot be read at build time, so that
    component makes nothing. An item with no question or no answer is left out.
  - An answer written in Markdown (`**bold**`, a link, a list) becomes plain text, then goes through `htmlText` like every
    other structured data text (see "Text is plain"). A question is treated the same way.
  - A component with `structuredData={false}` (the same key as a section's, see "A section can opt out") makes nothing.
  - The collection must be `format: 'mdx'`; a Markdown or JSON collection with `faq` stops the config in plain words. A
    page that has no such component, or an MDX file that cannot be read, gets no `FAQPage` (the site's own build reports
    a broken file).
  - `mdxFaqNode(collection, entry)` from `@markstage/astro/seo/data` gives the node to a site that writes its own head.
- **Text is plain.** Every piece of structured data text that can come from an HTML field is made plain by one helper,
  `htmlText` (`@markstage/core/html-text`): the questions and answers of an FAQ, a video's title and description, a
  breadcrumb's name, the page's name and description and the headline, description, name and section of a collection's
  `schema`. Tags become spaces; entities become the characters they stand for, named (`&amp;`, `&nbsp;`, `&rsquo;`,
  `&eacute;` …) and numeric (`&#160;`, `&#x2019;`); every kind of space (a no-break space, a thin space) becomes a normal
  one; runs of white space become one; soft hyphens and zero-width characters are dropped. An entity is decoded once
  (`&amp;nbsp;` is the text `&nbsp;`), an escaped tag (`&lt;b&gt;`) stays text, and something that is not an entity
  (`AT&T`) is left alone. The tags and the meta description are not changed by this; it is only the JSON-LD text.
- **Breadcrumbs**: the `trail` prop, the page itself last; one crumb makes none. A site whose pages show no crumbs does
  not have to compute the trail in each layout: see "Breadcrumbs without visible crumbs" below.
- **Your own**: `jsonLd={[node, …]}` adds nodes to the graph; `faqNode`, `videoNode` and `breadcrumbNode` from
  `@markstage/astro/seo/data` build the usual ones.

### Breadcrumbs without visible crumbs

A page that shows no breadcrumb trail still wants a `BreadcrumbList` in its structured data. Instead of computing the
trail in every layout, the collection says where it comes from:

```js
{ id: 'pages', format: 'json', /* … */ url: '{uri}',
  breadcrumbs: { names: { '/blog/': 'Blog' } } }          // or just `breadcrumbs: true`
```

**Which source wins**, the first one found:

1. **The `trail` prop** of `<Head>`: `[{name, path}]`, the page itself last. It always wins, also on a page whose
   collection has a rule. `trail={[]}` means "no trail".
2. **The page's own field**, a list in its front matter or JSON (key `breadcrumbs`, or `key` in the setting):

   ```yaml
   breadcrumbs:
     - { name: Home, path: / }
     - { name: Guides, path: /guides/ }
   ```

   A crumb says `name` (or `title`, `label`) and `path` (or `url`, `href`); the path is a path of the site or a full
   address. A crumb written as a path alone (`- /guides/`) is named by the page that lives there, else by its last
   segment. The page itself is added last when the list does not end with it. A field that holds no crumb is ignored.
3. **The rule**, built from the page's path and its parent pages: `Home`, then every parent address on the path that
   **exists**, then the page. `/services/seo/audit/` gives Home › Services › SEO › the page, where "Services" and "SEO"
   are the titles of the live entries (of any collection with a `url`) that have the addresses `/services/` and
   `/services/seo/`. A parent nobody owns is left out, so the trail never points to a page that is not there; a draft, a
   protected or a scheduled entry does not count. A list page that no entry owns (`/blog/`) is named in `names`.
   On a language copy, Home is the copy's home page and the parents are the copy's.

`breadcrumbs: true` turns on the field and the rule. In full:

| Setting | Default | What it does |
|---|---|---|
| `key` | `'breadcrumbs'` | the field that holds the page's own trail; `false` for none |
| `path` | `true` | the rule; `false` to use the field only |
| `home` | `'Home'` | the name of the first crumb; `false` leaves it out |
| `names` | `{}` | `{ '/blog/': 'Blog' }`: pages that no entry owns, by their path |

A collection with no `breadcrumbs` setting builds no trail on its own (it is the `trail` prop, as before). The home page
has one crumb, so it makes no `BreadcrumbList`. The names go through `htmlText` like every other structured data text.
The setting is checked when the site starts, in plain words.

### Services and offers

A collection of services maps to `Service` pages. `schema: { type: 'Service', ... }` takes the same field keys as an
article, and:

```js
{ id: 'services', /* … */
  schema: { type: 'Service', serviceType: 'kind', areaServed: 'areas', offers: 'plans',
            hasOfferCatalog: { value: { name: 'Plans', items: [{ name: 'Basic' }, { name: 'Pro' }] } } } }
```

- The **provider** is the site's Organization (its `@id` is the same on every page) unless the mapping names another
  (`provider: 'partner'`, a name or an address of an Organization's `@id`).
- The **name**, description, address and picture follow the page's own words when the mapping does not name them.
- `serviceType` is text; `areaServed` is a place name or country code, or a list of them.
- `offers` reads a field that holds one offer or a list: `{name, description, url, price, priceCurrency,
  availability, itemOffered}`. A price is a number or digits (`49`, `"49.00"`, `"$1,200"`); a currency is its three
  letters (`"USD"`); `availability` is `InStock`, `OutOfStock`, `PreOrder` and so on. A price that is not a number
  (`"from ten"`) and a currency that is not three letters are left out, never guessed. An offer with no name, price
  or item is left out.
- `hasOfferCatalog` takes `{name, items: [{name, description, url, type, price, priceCurrency}]}`; each item becomes an
  Offer for a Service (or `type: 'Product'`).

The same builders are in `@markstage/astro/seo/data` for a site that writes its own nodes (they return plain objects;
a part that already has an `@type` is passed through as it is). They are built to be passed to `<Head jsonLd={[…]}>`:

```js
import { serviceNode, offerNode, offerCatalogNode, orgId } from '@markstage/astro/seo/data';
const service = serviceNode({ id: `${url}#service`, name: 'SEO', serviceType: 'SEO', provider: orgId(site),
  areaServed: ['CA', 'US'], offers: [{ name: 'Basic', price: 500, priceCurrency: 'CAD' }] }, { absolute });
```

`serviceNode` also takes:

- `alternateName`: another name the service goes by, or a list (the name itself is not repeated).
- `audience`: who it is for: a text (`'Small businesses'`, an `Audience` with that `audienceType`),
  `{ audienceType, type: 'BusinessAudience' }`, or a list (`audienceNode`). A ready schema.org node, an object with
  `@type`, is written as it is, so a site whose earlier markup described its audience its own way keeps it:
  `audience: { '@type': 'BusinessAudience', name: 'Small businesses', numberOfEmployees: { '@type': 'QuantitativeValue', maxValue: 50 } }`.
  An `{ '@id': '…' }` that points at a node elsewhere in the page's graph is kept too.
- a price range as its offer: `offers: { lowPrice: 499, highPrice: 2500, priceCurrency: 'CAD', offerCount: 3 }` is an
  `AggregateOffer` (`aggregateOfferNode`; `offerNode` gives one whenever an offer has `lowPrice`, `highPrice` or
  `offerCount`). The prices are read like an offer's; a high price under the low one, and a count that is not a whole
  number, are left out.
- `availableChannel`: how the service is reached, a `ServiceChannel`: `{ name, url, phone, email, availableLanguage }`,
  where `url` is the page it is booked or used on (`serviceUrl`, made absolute) and a phone or email is its
  `servicePhone` (a `ContactPoint`); a node or a list too (`channelNode`).

```js
serviceNode({ name: 'Website audit', alternateName: 'Site audit', audience: 'Small businesses',
  offers: { lowPrice: 499, highPrice: 2500, priceCurrency: 'CAD' },
  availableChannel: { name: 'Book online', url: '/book/', phone: '+1 555 010 0100' } }, { absolute });
```

`serviceNode` returns null without a name; `offerCatalogNode` without items; `offerNode` when it has no name, price
or item.

`headFor(config, props)` and `headHtml(model)` in `@markstage/astro/seo/data` give the same head without Astro, for a
site that writes its own layout or a script.


## Footer parts

Ready-made parts for a site's footer, on by default and turned off in **Site settings → Footer**, with their words in
the same settings file (`footer`), per locale: "Built with Markstage" (`<BuiltWith />`) and "Read as: Human | Agent
(Markdown)" (`<ReadAs />`, a link to the page's Markdown copy). What each draws, its settings,
its look and its data for a site that draws its own: [FOOTER.md](FOOTER.md).


## The settings screens and API

<!-- head-kit: settings (settings-ui) -->

The owner sets everything above in **Site settings**, three parts that show only on a site with `head` in
`markstage.config` and only to an owner or an administrator (an editor opening their address is told "Not available
to you"):

- **Search & AI** (`#/settings/search-ai`): three switches (a Markdown copy of every page, the OKF bundle, llms.txt),
  each with one sentence of why and, while it is on, the addresses it makes in full (`https://<siteUrl>/index.md`,
  `/okf/index.md`, `/llms.txt`, `/llms-full.txt`) with the shared copy and open icons; a list of page paths to leave
  out; the feeds: one switch, **RSS feeds** (off writes `"feeds": false`), and while it is on a row per feed. With
  nothing set the row is the automatic feed, said in a line above it; changing it saves the list, and a list that is
  the automatic one again is saved by leaving `feeds` out. A feed is a row (title, its address with copy and open); the open one is in the URL
  (`#/settings/search-ai?feed=<id>`) and shows its form: title, address (ends in `.xml`), short description, the kinds
  of page it lists (the site's collections, by their labels) and how many items. A feed's `id` is made from its
  address and never shown. Then **Social**: the site name, page language, the card shape on X, the handle, the
  default share picture and the two icons, each with one sentence under it, and **Organization**: the company's name,
  logo, contacts and profile links, and **Sitemap and robots.txt**: the two switches with their addresses, a switch for
  pictures, the AI crawlers to keep out (each by who runs it and what it does) and paths to keep every crawler out of.
- **Footer** (`#/settings/footer`): one switch per footer part ("Built with Markstage", "Read as"), with one sentence of what it is
  and, while it is on, its words (each field shows the words in use; emptied, it goes back to the default). On a site
  with more than one locale, each other locale has its own fields, empty for "the main words" with those as the
  placeholder. See "Footer parts" above.
- **Tracking** (`#/settings/tracking`): one field per tool (Tag Manager, Analytics 4, Ahrefs, Skald, Plausible) with
  its hint under it and the tool's own example as the placeholder. An ID is checked as it is typed with the
  pattern the build uses (the server sends it as the source of a regular expression), the message sits under the
  field and Save waits while any ID is wrong. Then the Tag Manager load choice ("On the first click, key or scroll
  (faster pages)", the default, or "At once"), and a note that consent banners belong inside the tag manager.

Each part has one Save and a Discard. A save writes the whole settings file with only that part's keys changed (every
other key is kept as it was, so the two parts never undo each other), commits it as the person and builds the site;
the toast has **Undo**, which puts the file back as it was. A server refusal (`422`) shows under the field it is
about, and the first feed with a problem opens. If the file changed since the page loaded (`409`) Save is replaced by
"Someone else changed these settings; reload to see theirs" and a Reload button. Every state is in the URL: the part,
and the open feed.

**API.** `GET head` and `PUT head` (docs/API.md "Head settings"). The file is `head.file` (default
`src/site/head.json`), written pretty-printed (two spaces, a newline), inside the content repo and never through a
link. Everyone who may look at the design reads it; `head.write` (owner, administrator) changes it, audited as
`head.write`. A save is checked by core's `readHead` (the same checks as the build and the editor), committed
("Site settings: search and AI", "…: tracking", "…: footer", or the parts that changed), and followed by the build and deploy job a design save
starts; if that job fails the file is put back.


## The page's Content-Security-Policy

When the page has its own `<meta http-equiv="Content-Security-Policy">`, the build adds to it exactly what the
tracking tags need, and nothing else:

- the `'sha256-…'` hash of the loader script in `script-src` (and the origins of the tools' scripts);
- each tool's origins in `connect-src`, `img-src` and `frame-src`.

A directive the policy does not have is made from `default-src`, as browsers do. A policy with a bare
`'unsafe-inline'` in `script-src` gets no hash (it would switch `'unsafe-inline'` off). A page with no CSP `<meta>` is
left as it is. Running the build step again changes nothing. This is proven in Chromium under `default-src 'self'`:
no violation, the tools' scripts load, and the same loader under a policy that was not widened is blocked.

**A server that sets the policy in an HTTP header** (not a meta tag) must add these itself. The kit cannot change a
header.

| Tool | script-src | connect-src | img-src | frame-src |
|---|---|---|---|---|
| Google Tag Manager | `https://www.googletagmanager.com` | `https://www.googletagmanager.com` `https://*.google-analytics.com` `https://*.google.com` | `https://www.googletagmanager.com` `https://*.google-analytics.com` | `https://www.googletagmanager.com` |
| Google Analytics 4 | `https://www.googletagmanager.com` | `https://www.googletagmanager.com` `https://*.google-analytics.com` `https://*.google.com` | `https://www.googletagmanager.com` `https://*.google-analytics.com` | `https://www.googletagmanager.com` |
| Ahrefs | `https://analytics.ahrefs.com` | `https://analytics.ahrefs.com` | none | none |
| Skald | `https://app.skaldanalytics.com` | `https://app.skaldanalytics.com` | none | none |
| Plausible | `https://plausible.io` | `https://plausible.io` | none | none |

Also add the loader's hash to `script-src`. It is the hash of the text of the script marked `data-markstage-head`, so
it changes whenever an ID or `gtmLoad` changes. Read it from a built page:

```
node -e "import('@markstage/core/csp').then(({cspHashes})=>console.log(cspHashes(require('fs').readFileSync('dist/index.html','utf8')).script))"
```

(That prints the hash of every inline script on the page; the loader's is one of them.) Tag Manager's frame needs
`frame-src` for its `<noscript>` frame as well.

Where these come from (read on 26 Nov 2026):

- Google Tag Manager and Google Analytics: Google's guide "Use Tag Manager with a Content Security Policy",
  developers.google.com/tag-platform/security/guides/csp (Analytics without Ads features).
- Ahrefs, Skald, Plausible: their help pages name no policy. The origins come from reading each script as it is served:
  Ahrefs posts to `/api/event` on its own origin, Skald sends to `/traffic-beacon` on its own origin, Plausible posts
  to `https://plausible.io/api/event`.

**Tags the owner adds inside Tag Manager are not covered.** Google Ads, Floodlight, custom HTML and other vendors need
their own origins (Google's guide lists Google's), and a Custom JavaScript variable needs `'unsafe-eval'`. On a site
with a strict policy, add what the container's tags need to the policy by hand.
