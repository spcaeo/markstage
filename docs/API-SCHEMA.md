# Field types from Astro's own zod schemas

A JSON page (a page made of sections) needs to know its field types: which field is a choice, which is a picture,
which section kinds exist. Markstage can read them from a Keystatic config (docs/API.md "Field schema"). A site without
Keystatic already describes its content in `src/content.config.ts`, in zod, so Markstage can read that instead. Without
either, the editor guesses the types from the data: a choice is free text, "Add section" offers only the section types
already on the page, and no default is known.

## Turn it on

In `markstage.config`:

```js
export default {
  collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } }],
  schema: { astro: true },
};
```

- `schema: { astro: true }` reads `src/content.config.ts` (also `.mts`, `.js`, `.mjs`, and Astro's older
  `src/content/config.ts`). `schema: { astro: './path/to/content.config.ts' }` names the file.
- Name `keystatic` or `astro`, not both.
- Each JSON collection takes the content-config collection with the same name, else the one named like its folder
  (`src/content/pages` is `pages`). `schema: { astro: true, collections: { pages: 'landingPages' } }` names one by hand.
- It works the same in `astro dev` and on the Markstage server. Restart the server after changing the config; `astro dev`
  reads a changed content config by itself.
- Zod 3 and zod 4 are both read. The config may be TypeScript: Node 22.18 and newer strip the types by themselves, older
  Node versions (22.13 and up) are helped by Markstage. A schema may be a function of Astro's `{ image }`.

Astro's `astro:content` module only exists inside Astro's own build, so Markstage answers it with a small stand-in
made from the site's own zod (`astro/zod`, else `zod`): `defineCollection`, `z`, `reference` and `image`. Nothing else
of `astro:content` (`getCollection` and so on) runs while the config is read.

## What each zod type becomes

| In zod | In the editor |
|---|---|
| `z.string()` | text; `.url()` a link, `.max(200)` or more a text area, `z.iso.date()` or `z.date()` a date |
| `z.number()`, `.int()` | number |
| `z.boolean()` | checkbox |
| `z.enum([...])`, a union of `z.literal` | a dropdown |
| `z.object({ src, alt })`, `{ href, text }` | an image, a link; any other object is a group of fields |
| `z.array(x)` | a list |
| `z.discriminatedUnion('discriminant', [z.object({ discriminant: z.literal('hero'), value: heroSchema }), ...])` | the section kinds: "Add section" offers every one, also on a page that has none yet |
| `image()` (Astro's helper), `reference('authors')` | an image picker, a pick from that collection's entries |
| `.optional()`, `.nullable()`, `.default(x)`, `.describe(text)` | may be missing, may be null, what a new item starts with, a hint under the field |
| anything else (`z.record`, a flat union, a union of numbers) | shown as stored, read-only |

- A section list is read when every option is `{ <tag>: z.literal(kind), <key>: schema }` with the same one other key,
  stored as `{ "discriminant": "hero", "value": {...} }`. Options with several flat fields are not a section list; the
  field is shown read-only.
- `options` (next to `astro`) is as for the Keystatic adapter: `rich`, `multiline` and `roles`, each called with the
  zod schema and the dotted path (`pages.sections.*.value.lead`). A relationship needs no `options.collections`, because
  `reference('authors')` names the collection.

## What a save writes

Inserted values take the schema's key order. A field that may be missing (`.optional()`, `.default(x)`) is left out of
the file when it holds nothing, or a plain value equal to its default, because zod fills it in. A list or an object
that may be missing stays, since adding to a list needs it there. A required field keeps its empty value, so the
editor shows what is still to be filled in. In the editor, a choice that is required has no "(none)", and a missing
choice shows its default.

## The free check

The same schema is a check. `markstage-server validate [<collection>[/<id>]] [--json]` runs it on the entries on disk
and prints each refused field with its path:

```
pages/home
  sections.0.value.tone: Invalid option: expected one of "light"|"dark"
1 entry checked, 1 refused by the schema.
```

The exit code is 1 when any entry is refused, so it fits a pre-commit hook or CI. It checks only JSON collections that
have a schema (the others are named in the last line). It never blocks a save: an empty heading on a section just
added is not an error while the writer is still typing; the site's own build stays the final check.

For code: `@markstage/core/json/zod` has `loadAstroContent(file, options)`, which gives `{ described, policy,
validate(collection, data) }`, and `zodSchema(collections, options, { image })` for a collections object you already
have.
