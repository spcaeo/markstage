# Footer parts: Built with Markstage and Read as

Ready-made parts for a site's footer, from `@markstage/astro`. Each one is **on by default**: it shows wherever the
footer places it until the owner turns it off with one switch in **Site settings → Footer**. Its words come from the
same settings file (`footer`), so the owner changes them there and gives each locale its own. The settings file is the
head kit's, so the switch is on a site with `head` in `markstage.config` ([HEAD-KIT.md](HEAD-KIT.md) "Turning it
on"). The starter's footer has them ([STARTER.md](STARTER.md)); an existing site adds them once to its footer.

```astro
---
import BuiltWith from '@markstage/astro/BuiltWith.astro';
import ReadAs from '@markstage/astro/ReadAs.astro';
---
<footer class="site-foot">
  <ReadAs />
  <BuiltWith />
</footer>
```

## Built with Markstage

`<BuiltWith />` draws one link, "Built with Markstage", to the project page (https://spcaeo.github.io/markstage/,
`PROJECT_URL` in `@markstage/core/head`). It opens in a new tab (`target="_blank" rel="noopener"`) and is never
`nofollow`. When the switch is off it draws nothing at all.

```html
<span class="ms-built-with"><a class="ms-built-with__link" href="https://spcaeo.github.io/markstage/" target="_blank" rel="noopener"><span class="ms-built-with__text">Built with Markstage</span></a></span>
```

| Prop | What |
|---|---|
| `class` | More classes for the outer `<span>`, beside `ms-built-with` |
| `text` | The words, when the site keeps them itself (its settings entry, [SETTINGS-PAGE.md](SETTINGS-PAGE.md)); the settings' words by default |
| `bind` | The path of `text` in the entry being edited, so the words are typed where they stand on the settings page (`bind="footer.credit"`) |

## Read as: Human | Agent (Markdown)

`<ReadAs />` offers the two ways to read the page: as it is, or as its Markdown copy, the plain text the head kit writes
next to every indexed page for AI tools and agents ([HEAD-KIT.md](HEAD-KIT.md) "Markdown copy of every page"). It
reads "Read as: Human | Agent (Markdown)". "Human" is the page itself, marked `aria-current="true"`; "Agent
(Markdown)" is a link to the copy (`/posts/hello/` → `/posts/hello.md`, the home page `/index.md`) with
`type="text/markdown"`. The two are one group (`role="group"`) named by its words, so a screen reader says "Read as,
group".

```html
<span class="ms-read-as" role="group" aria-label="Read as">
  <span class="ms-read-as__label" aria-hidden="true"><span class="ms-read-as__words">Read as</span>:</span>
  <span class="ms-read-as__choice ms-read-as__human" aria-current="true">Human</span>
  <span class="ms-read-as__sep" aria-hidden="true">|</span>
  <a class="ms-read-as__choice ms-read-as__agent" href="/posts/hello.md" type="text/markdown"><span class="ms-read-as__words">Agent (Markdown)</span></a>
</span>
```

**A page with no copy.** The head kit writes no copy for a page marked `noindex`, the 404 page, a page in
`markdown.skip`, or any page when the copies are off (HEAD-KIT.md "Pages left out"). There "Agent (Markdown)" is plain
text, not a link, with the reason as its `title` and, for screen readers, after it: "This page has no Markdown
copy." The link never points at a file that is not there.

- `<ReadAs />` knows the 404 page, `markdown.skip` and the switch by itself. A page marked `noindex` it learns from its
  `robots` prop, or from the page's fields (`data` or `entry`) at the key `<Head>` reads (`seo.robots`). Pass the same
  value the page gives its robots meta: `<ReadAs robots={robots} />`.
- If a page says `noindex` in its head and `<ReadAs />` was not told, the build makes the link plain text on that page
  and says so in its log, naming the pages. `astro dev` and the editor's canvas still show the link there until the
  site passes `robots`, so pass it.

| Prop | What |
|---|---|
| `class` | More classes for the outer `<span>`, beside `ms-read-as` |
| `robots` | The page's robots (`"noindex, follow"`, or a list): with `noindex` or `none` the page has no copy |
| `data`, `entry` | The page's fields, or its entry: the robots are read from them as `<Head>` reads them |
| `path` | The page's address, when it is not the one being drawn |
| `words` | Some or all of `{label, human, agent, noCopy}`, when the site keeps them itself; the settings' words by default |
| `bind` | The path of `words` in the entry being edited (`bind="footer.readAs"` edits `footer.readAs.label` and the rest), so they are typed where they stand on the settings page |

## The settings

```json
{
  "footer": {
    "builtWith": { "enabled": true, "text": "Built with Markstage" },
    "readAs": { "enabled": true, "label": "Read as", "human": "Human", "agent": "Agent (Markdown)", "noCopy": "This page has no Markdown copy." },
    "translations": { "fr-CA": { "builtWith": { "text": "Fait avec Markstage" }, "readAs": { "label": "Lire en", "human": "Humain" } } }
  }
}
```

- `enabled` is the switch: `false` turns the part off on every page. It is `true` when left out, so a site gets the
  part as soon as its footer has it.
- The words are text, spaces tidied: at most 80 characters for the credit, 40 for each of the "Read as" words and 120
  for its reason. An empty word is the default one (to show nothing,
  turn the part off).
- `translations` gives the pages of another locale their own words, keyed by the locale's `code` in
  `markstage.config` (`locales`); a word it leaves out is the main one. A part has one switch for every locale. A
  site with `locales` may only name its own codes; a site without them may name any language. A page's locale is
  found from its path, the same way as for hreflang.
- Wrong values are named in plain words, like every other part of the file, and the build stops on them.

## The look

The parts are plain on purpose: they take the footer's own font and colour, so they fit any footer without a style of
their own. Every rule they bring is wrapped in `:where()`, which has no weight, so any rule of the site wins. Style
them through the classes, or set these custom properties to the site's own theme tokens:

| Property | What it colours | When it is not set |
|---|---|---|
| `--ms-footer-text` | the words around the links | the footer's colour |
| `--ms-footer-link` | the links | the footer's colour |
| `--ms-footer-focus` | the focus ring of a link | the link's colour |
| `--ms-footer-current` | "Human", the choice the reader is on (also bold) | the footer's colour |

```css
.site-foot {
  --ms-footer-link: var(--color-accent);
}
```

No colour is written into them. The links and the "Read as" choices are at least 24px tall (a tap target on a phone),
and the links show a 2px outline when they have keyboard focus.

| Class | What |
|---|---|
| `ms-built-with`, `ms-built-with__link`, `ms-built-with__text` | The credit, its link, its words |
| `ms-read-as` | The "Read as" group (an inline flex row that wraps) |
| `ms-read-as__label`, `ms-read-as__sep` | "Read as:" and the bar between the choices |
| `ms-read-as__choice` | Each choice; `ms-read-as__human` the page, `ms-read-as__agent` the copy (`is-none` with no copy) |
| `ms-read-as__words`, `ms-read-as__why` | The words of a choice; the reason a page has no copy (hidden but read aloud) |

## For a site that draws its own

`@markstage/astro/footer` gives the same data: `footerOf(Astro)` returns each part's switch and its words in the
page's locale, `PROJECT_URL` the project page, and `markdownPathOf(Astro, {robots})` the address of the page's
Markdown copy, or `null` where the head kit writes none (it takes the same `robots`, `data`, `entry` and `path` as
`<ReadAs />`).

```astro
---
import { PROJECT_URL, footerOf, markdownPathOf } from '@markstage/astro/footer';
const { builtWith, readAs } = await footerOf(Astro);
const md = await markdownPathOf(Astro, { robots });
---
{builtWith.enabled && <a href={PROJECT_URL} target="_blank" rel="noopener">{builtWith.text}</a>}
{readAs.enabled && md && <a href={md} type="text/markdown">{readAs.agent}</a>}
```

Without `head` in `markstage.config` there is no settings file: each part is on, with its default words.
