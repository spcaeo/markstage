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
| `nginx` | `false` | The build writes `redirects.nginx`, the maps a site served by nginx includes. |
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
| `redirects.nginx` (with `nginx: true`) | a site served by nginx | include it and add five lines, below |

Both slash forms of a path are written (`/old/` and `/old`). An address with a query (`/?p=123`) is in `_redirects` and
in the nginx file only: a page cannot match it.

**nginx.** Put the file where nginx can read it and include it inside `http {}`, then add this to the site's `server {}`:

```nginx
include /etc/nginx/markstage/redirects.nginx;   # inside http {}

# inside server {}
if ($ms_redirect_301) { return 301 $ms_redirect_301; }
if ($ms_redirect_302) { return 302 $ms_redirect_302; }
if ($ms_redirect_303) { return 303 $ms_redirect_303; }
if ($ms_redirect_307) { return 307 $ms_redirect_307; }
if ($ms_redirect_308) { return 308 $ms_redirect_308; }
```

nginx takes only a written-out status in `return`, never a variable, so the file holds one map per status:
`$ms_redirect_301` is the new address of a 301 rule and empty for any other request, and so on. A request matches at most
one of them. The five lines never change when the rules do, and the top of the file repeats them. `$ms_redirect_to` is the
new address whatever its status, for a site that writes its own `return`. A test loads the file into a real nginx
(`nginx -t`) and checks that each rule answers its own status and address.

## Importing redirects

Redirects from an SEO plugin live in a database table of the old site, so a WordPress export file does not have them.
Export them from the plugin and import the file, on the Redirects screen (**Import**: choose the file, check it, import it)
or on the server:

```
markstage-server redirects import <file> [--from rankmath|redirection|ids] [--replace] [--dry] --as <email>
```

(The API is `POST /site/redirects/import`, docs/API.md "Redirects".)

- **Rank Math** (Redirections, Import & Export, Export), **Redirection** (Tools, Import/Export, CSV) and a **CSV
  built from WPGraphQL** are read by one reader, which finds the columns by name. `--from rankmath` and `--from redirection`
  are the same reader, and with no `--from` it works out the format from the file. Only the old and the new address are
  required; the other columns are used when they are there. The sample header lines:

  | Export | Header line | Notes |
  |---|---|---|
  | Rank Math's own CSV (sample from its documented columns, not yet checked against a real export) | `id,sources,url_to,header_code,hits,status,created,updated,last_accessed` | `sources` is PHP-serialized text (`a:1:{i:0;a:2:{s:7:"pattern";…s:10:"comparison";s:5:"exact";}}`); the pattern and how it matches are read out. A source may hold several patterns: each becomes a row. |
  | Redirection's CSV | `source,target,regex,code,type,match,hits,title,status` | `code` is the HTTP code; `type` is the word `url`. `regex` is `1` for a pattern. |
  | A CSV built from the WPGraphQL Rank Math fields (not a file Rank Math or WPGraphQL writes itself: a script queries Rank Math's redirections through GraphQL and saves the rows) | `id,status,type,sources,to` (or `destination` for `to`) | `type` is the GraphQL enum, `REDIRECT_301`, `REDIRECT_302`, `REDIRECT_307` or `REDIRECT_308` (or `CONTENT_DELETED_410`, `UNAVAILABLE_451`). `sources` is one or more `COMPARISON:pattern` joined by ` ; ` (`EXACT:old-page/ ; EXACT:older-page/`), where the comparison is Rank Math's (`EXACT`, `CONTAINS`, `START`, `END`, `REGEX`) and the pattern may have no leading slash; a plain path or a JSON list also works. `to` is a full address on the site or a path. `status` is `ACTIVE` or `INACTIVE`. |

  Column names are matched without regard to case, spaces, dashes and underscores (`header_code`, `Header Code` and
  `headercode` are one name). Every name the reader knows:

  | What | Column names it accepts |
  |---|---|
  | the old address (needed) | `source`, `sources`, `source_url`, `url_from`, `from`, `old_url`, `old_uri`, `url`, `request_url` |
  | the new address (needed) | `target`, `destination`, `destination_url`, `url_to`, `to`, `new_url`, `redirect_to`, `action_data` |
  | the HTTP status | `code`, `type`, `header_code`, `http_code`, `status_code`, `redirect_type`, `redirection_type` |
  | on or off | `status`, `enabled`, `state`, `active` (a row that is `disabled`, `inactive`, `deactivated`, `trash` or `0` is left out) |
  | a pattern flag | `regex`, `is_regex` (`1`, `true` or `yes` is a pattern) |
  | how the old address matches | `comparison`, `match`, `match_type` (only `exact` is imported) |

  The status is read by the three-digit number in the cell, so `301`, `REDIRECT_301` and `301 Moved Permanently` all mean
  301. A cell with no number, such as Redirection's `url`, means 301. Redirects with 301, 302, 303, 307 and 308 are
  imported. A source or target that is a full address on the site (`siteUrl`) becomes a path.
- **A page that is gone** (a 410, or a 451 "unavailable for legal reasons") is not a redirect: it has no new address.
  The redirects store holds redirects only, so such a row is not imported. It is named in the report as "a 410 (gone):
  the page was taken away, not moved", with its row number, so you can answer it with a 410 on the host.
- **`ids`**: the old-id list the WordPress importer wrote (`markstage/import/wordpress.json`): every `/?p=123` and
  `/?page_id=123` to the new address, and the old paths it kept when the site had no hook.

Only a plain old path to a new address is imported. A pattern (a regular expression, "starts with", "contains"), a row
the plugin had switched off, a page that is gone (a 410 or a 451) or another type that is not a redirect, an old address on another site
or a new address that is not usable is **named** with its row number, never dropped without a word. An old address that
the file already has keeps its place unless `--replace` is given. `--dry` shows what would be added and changed and
writes nothing. The import is one commit.

After an import the screen flags what needs a look, as it does for any redirect: chains (on one real site almost a quarter
of the old redirects were chains; the files the build writes already skip the extra hops, and the screen offers the final address),
loops, a page at the old address (the redirect never runs) and a new address that is not a page.
