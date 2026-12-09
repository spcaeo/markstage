---
title: "Markstage Roadmap: What Shipped, What Is Next and Later"
description: "What Markstage has shipped, by release, what is being built for the next one and what is planned later: npm packages, adapters beyond Astro, co-editing."
h1: "Markstage roadmap"
# One source of truth for every "coming" badge on the site, the Shipped list of /roadmap/ and the README's Roadmap
# section (compare.test.mjs and roadmap-shipped.test.mjs check them). status: in-progress (being built for the next
# minor release; the badge names it from package.json), planned (later) or shipped (no badge any more).
# A shipped item says when: `shipped: next` (on main, not released yet; `npm run release` writes the version in) or
# `shipped: x.y.z`, and where to read about it: `doc:` (a page of the site, as docs/mdx/ or demo/) or `feature:` (an
# id of /features/).
# rows: the rows of docs/COMPARISON.md whose Markstage cell the item changes; never a row Markstage already has as ✓.
items:
  - id: mdx
    title: MDX editing
    what: Edit the prose of MDX files on the page; code and components stay locked, shown as cards.
    status: shipped
    shipped: 0.4.0
    doc: docs/mdx/
    rows: [MDX]
  - id: import
    title: Import from WordPress, Ghost and Prismic
    what: Bring posts, pages, media, authors and redirects across from WordPress, Ghost or Prismic.
    status: shipped
    shipped: 0.4.0
    doc: docs/import/
    rows: []
  - id: server-image
    title: A ready server image
    what: A Docker image of the Markstage server, built and tested by CI.
    status: shipped
    shipped: 0.4.0
    doc: docs/docker/
    rows: []
  - id: starter-site
    title: A starter site
    what: An Astro blog with Markstage already set up, to start a new site from.
    status: shipped
    shipped: 0.4.0
    doc: docs/starter/
    rows: []
  - id: live-demo
    title: A live demo
    what: Try the editor on a sample blog in your browser, with no sign-up.
    status: shipped
    shipped: 0.4.0
    doc: demo/
    rows: []
  - id: ai-writing
    title: AI writing help on the page
    what: Rewrite, shorten or fix the grammar of a selection; the writer accepts or rejects each change, and nothing saves by itself.
    status: shipped
    shipped: 0.4.0
    feature: ai-rewrite
    rows: []
  - id: ai-providers
    title: More AI providers
    what: Any OpenAI-compatible endpoint, and local models such as Ollama, beside Anthropic.
    status: shipped
    shipped: 0.4.0
    feature: ai-providers
    rows: []
  - id: mcp-publish
    title: An MCP publish tool
    what: An AI agent may ask to publish, and the site's publish rules decide, as they do for a person.
    status: shipped
    shipped: 0.4.0
    doc: docs/api-mcp/#publishing
    rows: []
  - id: npm
    title: Packages on npm
    what: Install @markstage/astro and @markstage/server from npm, without a clone of the repository.
    status: shipped
    shipped: 0.12.0
    doc: docs/starter/
    rows: []
  - id: built-with
    title: A Built with Markstage credit
    what: A ready-made footer credit, on by default, turned off or reworded in Site settings, per locale.
    status: shipped
    shipped: 0.13.0
    doc: docs/footer/
    rows: []
  - id: read-as
    title: Read as Human or Agent (Markdown)
    what: A footer link to each page's Markdown copy, on by default, plain text with its reason where a page has none.
    status: shipped
    shipped: 0.13.0
    doc: docs/footer/
    rows: []
  - id: rss-default
    title: An RSS feed on by default
    what: /rss.xml of the dated collections without setting anything, one switch to turn it off, /feed/ kept from WordPress.
    status: shipped
    shipped: 0.13.0
    doc: docs/head-kit/
    rows: []
  - id: server-canvas
    title: The real page on the server, too
    what: The built editor on a server draws each article inside its real page, as astro dev does today.
    status: shipped
    shipped: 0.5.0
    doc: docs/canvas-fidelity/#on-a-server
    rows: []
  - id: head-kit
    title: Markdown for AI tools, feeds and tracking
    what: A Markdown copy of every page, llms.txt, RSS feeds and analytics tags by ID, set in Site settings.
    status: shipped
    shipped: 0.5.0
    doc: docs/head-kit/
    rows: []
  - id: zod-fields
    title: Field types from Astro's own schemas
    what: The editor reads a site's content.config.ts, so choices are dropdowns and Add section offers every section type.
    status: shipped
    shipped: 0.6.0
    doc: docs/api-schema/
    rows: []
  - id: seo-head
    title: Search, sharing and sitemaps
    what: One head component for titles, social cards and structured data, with social and company defaults, a sitemap and robots.txt, set in Site settings.
    status: shipped
    shipped: 0.6.0
    doc: docs/head-kit/
    rows: []
  - id: mdx-lists
    title: Lists in MDX components
    what: FAQ items, cards and other lists in an MDX component are edited as rows in the side panel.
    status: shipped
    shipped: 0.6.0
    doc: docs/mdx/#lists-and-groups
    rows: []
  - id: settings-page
    title: Site settings on a real page
    what: The header, footer and pop-ups are edited where they stand, on a real page of the site.
    status: shipped
    shipped: 0.6.0
    doc: docs/settings-page/
    rows: []
  - id: forms-uploads
    title: Forms and uploads
    what: reCAPTCHA v3 and hCaptcha beside Turnstile, file uploads checked by their bytes, safe SVG logos, phone numbers with a country, one form with variants, and a small browser script for every form.
    status: shipped
    shipped: 0.7.0
    doc: docs/api-inbox/#forms-and-the-inbox
    rows: []
  - id: adapters
    title: Adapters beyond Astro
    what: The core has no framework in it; more site generators after Astro.
    status: planned
    rows: []
  - id: co-editing
    title: Live co-editing
    what: Several people in one page at once, with live cursors, beside today's locks and three-way merge.
    status: planned
    rows: [Live co-editing (cursors), Real-time collaboration]
  - id: ai-translate
    title: AI translation of a whole site
    what: Draft every page of a site in another language in one run, for people to review.
    status: shipped
    shipped: 0.5.0
    doc: docs/api-translations/#ai-drafts-of-a-whole-site
    rows: []
  - id: ai-seo
    title: AI link and SEO suggestions
    what: Suggested internal links and fixes for search problems, for a person to accept.
    status: shipped
    shipped: 0.5.0
    doc: docs/api-ai/#kinds
    rows: []
  - id: multi-process
    title: More than one server process
    what: Several server processes on one data dir, on one machine, sharing the sign-in and share-link limits, the locks and the jobs.
    status: shipped
    shipped: 0.5.0
    doc: docs/scaling/
    rows: []
  - id: stable
    title: A stable 1.0
    what: After deeper quality, security and performance work.
    status: planned
    rows: []
---

Markstage is pre-release (0.x): a minor version may still change how things work. This page lists what is being
built now for the next release, what has shipped, and what is planned after it. We promise no dates beyond that.

Every "Coming in" or "Planned" badge on the comparison pages links here. The mark beside it is always what
Markstage does today.

Have a need that is not here? [Open a feature request](https://github.com/spcaeo/markstage/issues/new/choose).
