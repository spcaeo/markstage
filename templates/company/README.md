# The company template

A business site, ready to run, with Markstage set up: landing pages made of sections, a blog in topics, calls to
action that open one booking dialog, an exit popup, animations, and a copy of every page per country. The demo is a
made-up company, "Example Co", on `example.com`. Source-available under the Elastic License 2.0, like Markstage.

## What it looks like

Every picture is the demo site as it ships, or the Markstage editor open on it.

| | |
| --- | --- |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/home.jpg" alt="The demo home page of Example Co: a headline, two buttons, three short trust lines, a drawn picture of a work board, and a row of made-up client names." width="100%"><br><strong>The home page</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/home-sections.jpg" alt="Further down the home page: four numbers that count up, then a feature section with three points, each with an icon, beside a picture." width="100%"><br><strong>Numbers and feature rows</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/home-cards.jpg" alt="Three service cards with icons, then a four-step process." width="100%"><br><strong>Cards and steps</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/dark.jpg" alt="A service page in the dark theme: the same layout with dark backgrounds and light text." width="100%"><br><strong>Dark theme</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/article.jpg" alt="An article page: &quot;On this page&quot; in a side column, the title, the author with a picture, the date, the reading time, the topic and a cover picture." width="100%"><br><strong>An article</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/article-parts.jpg" alt="Inside an article: a callout card with an icon and a &quot;Book a free call&quot; button, then numbered steps joined by a line. A dark bar across the top repeats the offer, with a line that grows as the page is read." width="100%"><br><strong>Article parts and the sticky bar</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/blog.jpg" alt="The blog list: topic chips, then cards with a cover picture, the topic, the title, a line of text and the date." width="100%"><br><strong>The blog</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/booking-dialog.jpg" alt="The dialog every call to action opens: who the call is with, three points, a &quot;Pick a time&quot; button and &quot;Send a message instead&quot;." width="100%"><br><strong>The booking dialog</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/exit-popup.jpg" alt="The popup shown once a day when the pointer leaves through the top of the window: &quot;Wait!&quot;, one line, and a &quot;Book a free call&quot; button." width="100%"><br><strong>The exit popup</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/offer-box.jpg" alt="A dark box with two icons joined by moving dots, a title, short facts as chips, one main button, a quiet link and three trust lines." width="100%"><br><strong>The offer box</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/country-banner.jpg" alt="The home page in a British browser: a small card at the bottom left asks &quot;Looking for the United Kingdom version of this page?&quot; with a link to switch. Nothing moves the visitor by itself." width="100%"><br><strong>A copy per country</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/phone.jpg" alt="The home page on a phone: the logo, a Menu button, the headline, the two buttons one above the other." width="100%"><br><strong>On a phone</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/editor-page.jpg" alt="The Markstage editor on the home page: the list of its nine sections by name on the left (Hero, Logos, Stats and so on), and the real page on the right, ready to be edited in place." width="100%"><br><strong>A landing page in Markstage</strong> | <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/editor-add-section.jpg" alt="The same screen with &quot;Add section&quot; open: a picker of section types, each with a small drawing." width="100%"><br><strong>Adding a section</strong> |
| <img src="https://raw.githubusercontent.com/spcaeo/markstage/main/templates/company/screenshots/editor-post.jpg" alt="The Markstage editor on an article: the text as the page draws it, with lists and headings, and a hint that says &quot;Click any text to edit&quot;." width="100%"><br><strong>An article in Markstage</strong> |  |

## Run it

Inside a clone of Markstage, with its packages installed (`npm install` at the repo root):

```sh
cd templates/company
npm run dev        # the site at http://127.0.0.1:18241/ and the editor at http://127.0.0.1:18241/markstage/
npm run build      # the site alone, into dist/
npm test           # the build, then every check (about two minutes; the browser tests need Chrome)
```

A new site in a folder of its own, from the clone: `node scripts/create-site.mjs ../my-site --template company`.

## Change these six things first

| # | What | Where |
| --- | --- | --- |
| 1 | The address and the countries or languages | `src/site/site.mjs` |
| 2 | The name, tagline, booking calendar, trust words, services and the site-wide call-to-action words | `src/content/settings/site.json`, edited as a file: Markstage's editor opens a JSON entry only when it has a page. The name is read from here by the editor, `llms.txt` and the contact form's mail too |
| 3 | Colours, fonts and shape | the "Change these first" block at the top of `src/styles/tokens.css` |
| 4 | The logo and the browser icon | `src/components/header/Logo.astro`, `public/favicon.svg` |
| 5 | The menus | `src/content/navigation/main.json` (in Markstage: Site menus). An item with `entry` (`"pages/about"`) links to that page and follows it if its address changes; `href` is an address; with neither it is a heading. `section` says which header item is lit on a page whose address does not say (a post belongs to "blog") |
| 6 | The feed's title and description | `src/site/head.json`, under `feeds` (in Markstage: Site settings > Search & AI). It is a plain file Markstage reads, so it does not take the name from `site.json`: rename it here too |

Then replace the demo pages and posts in `src/content/` with your own, and the booking host in `public/_headers`.

## What is in it

| Part | What you get |
| --- | --- |
| Landing pages | 16 section types: hero, logos, stats, feature, cards, process, testimonials, use cases, timeline, text, FAQ, page list, sources, contact, booking, call to action. A page is a JSON file with a list of sections; each can be edited on the page in Markstage |
| Articles | Markdown posts under topics (`/<topic>/<slug>/`), with key takeaways, callout cards, FAQ, sources, tables that stack on a phone, key numbers, steps, quotes, figures, a click-to-play video block, "On this page", hover cards on links, an author box and "read next" |
| Lists | The blog with pages, a hub per topic, an authors page and a page per author |
| Calls to action | A sticky bar with a reading line, one booking dialog that every button opens, an exit popup with a page's own words, a closing card, a dark offer box, a strip under the FAQ, and a contact form that posts to Markstage's inbox |
| Motion | Reveal on scroll, count-up numbers and a light sweep on cards, all off when the visitor asks for reduced motion |
| Countries | US English at the root and British English under `/en-gb/`: the same files, respelled and re-linked when the site is built, with `hreflang`, one sitemap with every copy's `hreflang`, a picker in the footer and a banner that suggests the visitor's own copy and never moves them |
| Search and AI | Titles, descriptions, canonical links, one structured-data graph a page, a share picture, `robots.txt`, redirects, and Markstage's head kit: a Markdown copy of every page, `llms.txt` and an RSS feed |
| Checks | The build stops on a broken internal link, a missing or one-sided `hreflang`, two `h1`, a missing title or description, or two pages with one title |
| Look | Light and dark, four widths from a phone to a wide screen, 126 line icons and two fonts kept as files |

The style guide pages show every part once: `/styleguide/pages/`, `/styleguide/cta/` and the post
`/guides/article-style-guide/`. They ship with the demo. Before a site goes live, delete `src/pages/styleguide/` and
the demo posts and pages in `src/content/`.

Two things to know before going live:

- **The contact form needs a Markstage server.** It posts to Markstage's inbox on the site's own host. On a plain
  static host with no Markstage server it cannot send, and says so to the visitor.
- **The footer's "Edited with Markstage" line** is switched off by making `madeWith` empty in
  `src/i18n/en/chrome.json`.

## Where things are

| Path | What |
| --- | --- |
| `src/content/` | Pages, posts, authors, topics, menus and the site settings |
| `src/lib/schema/` | The fields of each kind of content |
| `src/components/sections/` | One component per section type |
| `src/components/article/`, `src/lib/article/`, `markstage/blocks/` | The article parts, how they are finished at build time, and how Markstage edits them |
| `src/components/cta/`, `motion/`, `contact/` | Calls to action, animations, the contact form (`cta/README.md` says how to use each) |
| `src/components/seo/`, `region/`, `locale/`, `src/lib/seo/`, `src/lib/locale/` | Head tags, structured data, the copies and their spelling (`src/lib/locale/README.md` says how to add a language) |
| `src/i18n/en/` | Every interface word, one file per area |
| `src/icons/` | The icons, as SVG files. Add one by saving it there under its Lucide name |
| `src/styles/` | `tokens.css` (the settings), `base.css`, `frame.css`, then one file per part |
| `markstage.config.mjs`, `markstage/page-fields.mjs` | What Markstage edits and how the editor draws it; the second file lists the fields of a page's 16 section types, so "Add section" offers all of them and a layout or an icon is a choice. It must say what `src/lib/schema/sections.ts` says: `test/editor.test.mjs` compares them |
| `test/` | The checks, one file per area |

## Not yet checked

- The organisation's logo in the structured data is `public/favicon.svg`. Search engines prefer a raster logo (PNG, at least 112 pixels square): add one and name it in `src/components/seo/Seo.astro`.
- A site made in a folder of its own with a real `npm install`. (Made with the packages linked from the clone, it
  builds and passes its own checks.)
- A Markstage server on the template: sign-in, publish, the contact form's inbox and mail.
- A real host for `public/_headers` and `_redirects` (their format is the one Netlify and Cloudflare Pages read).
- A real translated language with its own pages. The route and the checks are tested with a small French sample.
- Hundreds of posts.
- Contrast is measured at a desktop width only, and not for hover or focus states.
- The "no hard-coded words" check reads text between tags and spoken attributes. A word passed to a component as a
  setting is not seen by it.
- Screen readers, Safari and Firefox, and a full keyboard pass through every dialog.
