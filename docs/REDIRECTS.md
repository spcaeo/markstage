# Redirects: a built-in store, and import from other tools

A site that moves a page or an old site's address needs the old address to lead to the new one. Markstage ships a
store for that, so a site no longer writes its own hook. It keeps the redirects in one file in the site's repo, lets the
owner see, add and test them on the **Redirects** screen, and writes them out for the host at every build.

## Turning it on

Add `redirects: true` to `markstage.config`:

```js
export default defineConfig({
  siteUrl: 'https://www.example.com',
  redirects: true,
  // …collections
});
```

Or, to change where things go, an object (every key optional):

```js
redirects: { file: 'src/site/redirects.json', pages: true, nginx: true, locales: ['en-GB'] }
```

| Key | Default | What it does |
|---|---|---|
| `file` | `src/site/redirects.json` | The store, inside the repo. |
| `pages` | `true` | The build writes a small redirect page for each old path, for a static host that reads no redirect file. |
| `nginx` | `false` | The build writes `redirects.nginx`, two maps for a site served by nginx. |
| `locales` | none | Codes of the copies (as in `locales`) whose pages are the root's pages again under a prefix. A redirect of the root copy is written for each of them too: `/old/` to `/new/` also gives `/en-gb/old/` to `/en-gb/new/`. A row already written for a copy (by hand, or by a move) is kept as it is. |

A site that already has its own hook (`redirects: {command: [...]}`, docs/API.md "The redirects hook") keeps it: nothing
changes for that site.

## The file

```json
{
  "redirects": [
    {"from":"/old/","to":"/new/"},
    {"from":"/moved/","to":"https://other.example/page/","status":302},
    {"from":"/?p=123","to":"/new/"}
  ]
}
```

- `from` is a path on the site, written as visitors see it. For accents or other letters use the encoded form
  (`/caf%C3%A9/`).
- `to` is a path or a full `https://` address.
- `status` is 301 (the default, left out of the file), 302, 303, 307 or 308.
- `from` of the form `/?p=123`, `/?page_id=123` or `/?attachment_id=123` is an old WordPress address that a path cannot
  say. It is kept and written to the host's files, and left off the Redirects screen.

The Redirects screen (docs/API.md "Redirects") reads and writes this file through the shipped hook (the same one a site
writes for itself otherwise, docs/API.md "The redirects hook"); moving a page in
the editor adds its redirect by itself, and repoints any redirect that led to the old address, so a move never makes a
chain. Each change is one commit by the person.

## What the build writes

With `head` or `redirects` on, `astro build` writes these at the end, from the file. Chains are followed to their end
(A to B to C is written A to C, so a visitor makes one hop). A redirect that would loop, or that points at itself, is left
out and named in the build log. A file or page the site built itself is never written over.

| File | For | How to use it |
|---|---|---|
| `_redirects` | Netlify and Cloudflare Pages read it by itself | nothing to do |
| a page at each old path (`/old/index.html`) | a static host that reads no redirect file: a refresh, a canonical link to the new address and a plain link | nothing to do |
| `redirects.nginx` (with `nginx: true`) | a site served by nginx | include it and add one line, below |

Both slash forms of a path are written (`/old/` and `/old`). An address with a query (`/?p=123`) is in `_redirects` and
in the nginx file only: a page cannot match it.

**nginx.** Put the file where nginx can read it and include it inside `http {}`, then add this to the site's `server {}`:

```nginx
include /etc/nginx/markstage/redirects.nginx;   # inside http {}

# inside server {}
if ($ms_redirect_to) { return $ms_redirect_code $ms_redirect_to; }
```

The file holds two maps, `$ms_redirect_to` (the new address, empty when there is none) and `$ms_redirect_code` (301
unless the rule says another).

## Importing redirects

Redirects from an SEO plugin live in a database table of the old site, so a WordPress export file does not have them.
Export them from the plugin and import the file, on the Redirects screen (**Import**: choose the file, check it, import it)
or on the server:

```
markstage-server redirects import <file> [--from rankmath|redirection|ids] [--replace] [--dry] --as <email>
```

(The API is `POST /site/redirects/import`, docs/API.md "Redirects".)

- **Rank Math** (Redirections, Import & Export, Export) and **Redirection** (Tools, Import/Export, CSV): the command reads
  the columns of either (`source`, `target` or `destination`, the type or code, the status) and tolerates the order and
  the names of the columns. A source or target that is a full address on the site (`siteUrl`) becomes a path.
- **`ids`**: the old-id list the WordPress importer wrote (`markstage/import/wordpress.json`): every `/?p=123` and
  `/?page_id=123` to the new address, and the old paths it kept when the site had no hook.

Only a plain old path to a new address is imported. A pattern (a regular expression, "starts with", "contains"), a row
the plugin had switched off, a type that is not a redirect (a 410 says the page is gone), an old address on another site
or a new address that is not usable is **named** with its row number, never dropped without a word. An old address that
the file already has keeps its place unless `--replace` is given. `--dry` shows what would be added and changed and
writes nothing. The import is one commit.

After an import the screen flags what needs a look, as it does for any redirect: chains (on one real site almost a quarter
of the old redirects were chains; the files the build writes already skip the extra hops, and the screen offers the final address),
loops, a page at the old address (the redirect never runs) and a new address that is not a page.
