# Countries and languages

The site has one copy per country or language. They are listed in `src/site/site.mjs`; everything else follows.

## How the copies work

- The default copy (en-US) lives at the root. A regional copy that has `everyPage` (en-GB, under `/en-gb/`) is every
  root page again under its prefix. The content is written once, in the default spelling.
- On a regional copy, `components/locale/Finish.astro` respells the page's words with the copy's spelling module
  (`markstage/spelling-en-gb.ts`, the same file the editor uses) and moves every internal link under the copy's prefix.
  It leaves code, `translate="no"` and `data-no-respell` alone. A link marked `data-region-link` stays as written
  (the region picker uses this).
- `components/seo/Seo.astro` writes the copy's own canonical, the same `hreflang` set on every copy (each copy, then
  `x-default` at the root), and the title and description in the copy's spelling. A page that is `noindex`, or whose
  canonical is another page, writes no `hreflang` at all.
- The region banner suggests the visitor's own copy from their browser's languages. It never redirects.
- One sitemap (`/sitemap.xml`) is written at the end of the build by Markstage's head kit, listing every copy's pages, each with its `hreflang` alternates.
- The build stops when an `hreflang` link names a page that was not built or does not link back, when an internal
  link points nowhere, when a page has two `h1`, or when two pages of one copy share a title
  (`src/lib/seo/check.mjs`).

## Add a regional copy (en-AU, en-CA)

1. Add an entry to `LOCALES` in `src/site/site.mjs` with `everyPage: true` and a `prefix`.
2. Add a spelling module in `markstage/` and name it in the entry (`spelling: './markstage/spelling-en-au.ts'`).
   Its default export is `(text) => text`. Copy `spelling-en-gb.ts` and change the word list.
3. Build. Every page now exists under the new prefix, with its hreflang, sitemap and banner.

## Add a translated language (French)

A translated language has only the pages someone translated, joined to the originals by groups. Steps:

1. **The copy.** Add an entry to `LOCALES` with a `prefix` (`/fr`), a `label`, an `ogLocale` and `words: 'fr'`. Leave
   `everyPage` out.
2. **The interface words.** Add a folder `src/i18n/fr/` with the same files as `src/i18n/en/`. A key it lacks falls
   back to English, so you can start with a few files.
3. **A route folder.** Make `src/pages/fr/[...slug].astro` that renders the pages whose `uri` starts with `/fr/`, and
   keep those pages out of the root route with `inTranslatedCopy(uri)` from `src/lib/seo/i18n.mjs`. Astro treats a
   folder named for a copy as that copy's own; without it Astro would also copy the French pages under `/en-gb/fr/`.
4. **The pages.** Add pages with `uri` `/fr/a-propos/` and so on, written in French.
5. **The groups.** In `src/site/translations.json`, add one group per page:

   ```json
   { "groups": [ { "en-US": "/about/", "fr": "/fr/a-propos/" } ] }
   ```

   Each page of a group then lists all its copies, the British one included, and the sitemap lists the
   French page with those alternates. A French page that is in no group has no `hreflang`. A link on a French page to
   an original that has a translation goes to the translation; any other link stays on the original.
6. Build. The checks name any set that does not point back.

## Things to know

- Links made in the browser (not in the page's HTML) are not moved by `Finish`. Build them from
  `document.documentElement.lang` or read the page's own links instead.
- `markstage.config.mjs` reads `LOCALES`, so the editor's region switch lists a new copy by itself.
- The Markdown copies, `llms.txt` and the feed come from the head kit, which reads the built pages, so they carry
  each copy's spelling without anything more.
