# Built-in sections: lists and prose

Most sites need the same two sections on their JSON pages (pages made of sections): a list of other pages (the newest
articles, the pages under a hub, an HTML sitemap) and a long piece of text (a legal page, an about story). Markstage
gives both. It gives the data and a plain default look; the site keeps its own markup and styles.

## The list section

A list is chosen by a query, not by hand. A new article is in every list it belongs to the next time the site is built,
and nobody has to edit the list.

### On a page

```astro
---
import List from '@markstage/astro/List.astro';
import { listItems } from '@markstage/astro/lists';

// the newest six articles tagged "news"
const items = await listItems({ collection: 'posts', tag: 'news', limit: 6 }, { here: Astro.url.pathname });
---
<List items={items} chips pageSize={6} />
```

`listItems(query, { here })` reads the site's content files at build time. `here` is the page's own address, used when
the query says `pathPrefix: '{here}'`.

### The query

Every filter takes one value or a list of values (any of them). Filters given together must all hold.

| Key | What it does |
|---|---|
| `collection` | Only entries of these collections (their ids in the site config). |
| `pageType` | Only entries of these page types (docs/API-PAGE-TYPES.md). |
| `pathPrefix` | Only pages whose address starts with this path (`/blog/`), or `'{here}'` for the page the list is on. |
| `includePrefix` | With `pathPrefix`: `true` also lists the page at the prefix itself (the hub), first, whatever the sort. It is listed even on its own page. |
| `depth` | With `pathPrefix`: at most this many levels below it. `1` lists only the pages directly under it (a hub's children). |
| `notUnder` | Leaves out the page at this path and every page under it (`'/blog/archive/'`), or under any of a list of paths. |
| `contains` | Only pages whose path holds this piece of text (`'pricing'`), or one of a list of them. |
| `exclude` | Leaves out the pages at these exact paths (`['/about/', '/contact/']`). The last slash does not matter. It wins over `includePrefix`. |
| `author` | Only entries by these authors (their slugs; co-authors count). |
| `section` | Only entries in these groups (what a collection's `group` says, the name the editor's search uses). |
| `tag` | Only entries with one of these tags. |
| `where` | `{<data key>: value or [values]}`: any key of the entries' data, dotted for one inside another (`{ 'topic': 'guides' }`). All must hold. |
| `sort` | `'date'` (the default), `'title'`, or a key of the entries' data (`'order'`). |
| `dateField` | With the date sort: the key of the entries' data that holds the date to sort by (`'pubDate'`). By default the date sort reads the collection's `fields.date`. An entry without the key goes last. |
| `direction` | `'desc'` (the default for dates: newest first) or `'asc'` (the default for everything else). |
| `limit` | At most this many, from 1 to 1000. |
| `noindex` | `true` also lists pages marked noindex. They are left out by default. |

A query that is not right (a collection that does not exist, a limit of 0) stops the build with a plain message.

Two common cases:

```js
// the hub page first, then the pages directly under it, in the order the pages say
await listItems({ pathPrefix: '/services/', includePrefix: true, depth: 1, sort: 'order' });

// articles newest first by the day they were published, when the collection's `fields.date` maps to the day they
// were last changed (for the head's dates)
await listItems({ collection: 'posts', dateField: 'pubDate' });
```

### What is never listed

Only live entries are listed, by the same rule as the head kit (docs/HEAD-KIT.md): not drafts, not protected entries,
not entries scheduled for later (`publishAt` after the build time). An entry without a page of its own is never
listed. The Markstage preview lists everything, so an editor sees a draft where it will appear.

### The data contract

Each item is:

| Key | Value |
|---|---|
| `collection`, `id` | Where the entry lives. |
| `title` | The entry's title (its id when it has none). |
| `url` | The page's address, a site path. |
| `date`, `modified` | ISO dates, or `null`. |
| `excerpt` | The entry's excerpt, else its SEO description, else empty. |
| `image` | `{ src, alt }` from the collection's `fields.image`, else its first picture setting, else `null`. |
| `author`, `authors` | The first author's slug, and all of them. |
| `tags` | The entry's tags. |
| `section` | The collection's group for the entry, or `null`. |
| `pageType` | Its page type's id, or `null`. |
| `data` | The entry's own data, for anything else the card needs. |

The types are in `@markstage/astro/lists` (`ListItem`, `ListQuery`).

### The site's own cards

The site owns the card markup. Draw the items yourself when the plain look is not yours:

```astro
{items.map((item) => (
  <article class="card">
    {item.image && <img src={item.image.src} alt={item.image.alt} />}
    <a href={item.url}>{item.title}</a>
    <p>{item.excerpt}</p>
  </article>
))}
```

### The plain default: List.astro

| Prop | What it does |
|---|---|
| `items` | The items from `listItems`. |
| `look` | `'cards'` (the default: picture, title, date and excerpt) or `'links'` (a plain list of links, for an HTML sitemap). |
| `chips` | Filter chips by tag above the list: "All" first, then one per tag. |
| `pageSize` | How many show at first. The rest are in the page, hidden, behind a "Load more" button. |
| `more` | The address of a pre-rendered next page (`/blog/page/2/`), so "Load more" is a link that works without the script. |
| `labels` | The words the visitor reads: `{ all, more, none }`. |
| `locale` | The date's language. The page's language by default. |
| `class` | A class of the site's own on the outer element. |

The chips and "Load more" are progressive enhancement: a small script (under 4 KB, no client framework) shows and hides
items that are already in the page. Without the script, the page shows the first items and the button, and the button
is a link when `more` is given. The editor's canvas draws the page as built, so it looks the same as the live page.

The look is plain on purpose. Style it with the classes (`ms-list`, `ms-list__item`, `ms-list__link`, `ms-list__chip`,
`ms-list__more` and so on) and the custom properties `--ms-list-gap` (the space between items), `--ms-list-card` (a
card's narrowest width), `--ms-list-accent` and `--ms-list-on-accent` (a pressed chip's colours).

### In the editor: dropdowns of the real choices

Tell Markstage which section kinds of your JSON pages are lists:

```js
// markstage.config.mjs
export default defineConfig({
  lists: { kinds: ['list'] },
});
```

In a section of those kinds, the fields named `collection`, `pageType`, `author`, `section` and `tag` become dropdowns
of what the content really has: the collections with a page of their own, the page types, the authors, the groups and
the tags in use. "Any" comes first and leaves the filter out. The other fields of the section (a heading, a limit) stay
as they are, the path options (`pathPrefix`, `includePrefix`, `notUnder`, `contains`, `exclude`) and `dateField` too:
a text field or a checkbox of the section's own. The section's component reads its fields and calls `listItems` with
them:

```astro
---
import List from '@markstage/astro/List.astro';
import { listItems } from '@markstage/astro/lists';
const { section } = Astro.props;
const items = await listItems(
  { collection: section.collection || undefined, author: section.author || undefined, tag: section.tag || undefined, limit: section.limit },
  { here: Astro.url.pathname },
);
---
<List items={items} look={section.look} />
```

## The prose section

A heading and a long rich text. The text is kept in the page's JSON as Markdown (the default) or as HTML, and an editor
types it on the page itself, with bold, italic, links, lists and headings, as in an article's body.

```astro
---
import Prose from '@markstage/astro/Prose.astro';
const { section, b } = Astro.props;   // b: the section's binder, sectionBinder(i) from @markstage/astro/bind
---
<Prose section={section} b={b} class="prose" />
```

| Prop | What it does |
|---|---|
| `section` | The section's value: `{ heading?, body, format? }`. |
| `b` | The section's binder, so the heading and the text are edited in place. In a normal build it adds nothing. |
| `format` | How `body` is kept when the section does not say: `'markdown'` (the default) or `'html'`. |
| `level` | The heading's level: 2 (the default), 3 or 4. |
| `class` | The class of the text's box: the site's own prose styles. |

Markdown is drawn with the same reader as the editor's (GitHub's tables, strikethrough and task lists). Only http(s),
mailto, tel, site paths and #anchors are kept as addresses; a link to anything else keeps its words and loses the link.
HTML in the text is the site's own and is written as it is.

When an editor types in a Markdown body on the page, Markstage writes Markdown back. The paragraphs and lists nobody
touched keep their bytes, so a save changes only what was typed.

### Adding it to your sections

Add a `prose` kind to the section union of your JSON pages, in zod:

```ts
z.object({
  discriminant: z.literal('prose'),
  value: z.object({ heading: z.string().optional(), body: z.string(), format: z.enum(['markdown', 'html']).optional() }),
}),
```

or in Keystatic:

```ts
prose: fields.object({
  heading: fields.text({ label: 'Heading' }),
  body: fields.text({ label: 'Text', multiline: true }),
}),
```

With `schema: { astro: true }` a section's panel shows the fields the section has, a choice as a dropdown with the
labels of `schema.labels` (docs/API-SCHEMA.md "Labels for a choice" and "What a section's panel shows").

Then draw it with `Prose.astro` where your page draws its sections. The same goes for a `list` kind with the filter
fields above.
