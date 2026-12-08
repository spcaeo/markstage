# Markstage API: messages and alerts

Part of the API contract (docs/API.md: its conventions, prefix and errors apply here). Split out of it to keep each
file readable: who hears about what (the alert rules and each person's choices), the site's forms, and the Inbox.

## Alerts: who hears about what

The site's rules (Settings → Alerts) say per kind whether it is on, which roles and people it reaches (besides the
people it is about, such as who started the job), extra addresses, and the channels it leaves by (`email`, `slack`,
`webhook`); the editor always shows it. Each person then chooses per kind that can reach them (My alerts): on or off,
and `now` (mail at once), `digest` (one mail a day at `notify.digestHour`, server time) or `editor` (only in the
editor). A person's default is `now` when their role is in `notify.email.roles` (who got alert mail before there were
rules), else `editor`. **Safety** kinds (`backup.failed`, `user.invited`, `user.role`, `env.rules-changed`, `signin.new-device`) are always
on and always go by mail; a person chooses only `now` or `digest`. A rule's extra addresses default to
`notify.email.to`, except for a personal kind (a sign-in, a message given to you). Mail comes from the rules' sender
name (else the name in `notify.email.from`) at `notify.email.from`'s address; the subject keeps the site's name.

- `GET site/alerts` (editor and above) → `{version, digestHour, channels: {email: {on, from, senderName, host, status,
  detail, lastAt}, slack: {on, host, status, detail, lastAt}, webhook: {…}}, kinds: [{kind, label, group, safety, on,
  roles, users: [{id, name}], extra, channels}], people: [{id, name, role}]}`. A channel not set up is `{on: false}`;
  `status` is how its last send went (`ok`, `error` or null), `detail` its answer.
- `PUT site/alerts {version, senderName?, kinds: [{kind, on?, roles?, userIds?, extra?, channels?}]}` (owner,
  administrator): only the kinds and keys sent change. `409 stale` with `current` when `version` is stale; `400` in
  plain words for an unknown kind or role, a person who is not a user, more than 20 addresses or one that is not an
  address, a sender name with `< > @ " , ; :`, or a safety kind turned off or out of mail. Kept in
  `<dataDir>/alert-rules.json` (0600; addresses never go in the repo). Audited `site.alerts` `{changed: [{kind,
  from, to}], senderName?: {from, to}}` → the view plus `changed: [kinds, 'senderName']`.
- `GET me/alerts` (anyone signed in) → `{version, digestHour, kinds: [{kind, label, group, on, delivery, locked}]}`,
  the kinds that can reach this person (by role, by name, or about them); `PUT me/alerts {version?, kinds: [{kind, on,
  delivery}]}` → the view plus `changed` (`409 stale`; `400` for a safety kind off or `editor`; off keeps the
  delivery). Audited `me.alerts` `{changes: [{kind, from, to}]}` (`to` is a delivery or `off`).

`POST site/notify/test {channel?}` (owner, administrator) sends a test alert through that channel (or every one):
`{channels: [{channel: "email"|"slack"|"webhook", ok, detail}]}` (`detail`: "sent to …", "answered 200", or what went
wrong in plain words). `400` for an unknown channel; `409 not-set-up` without `notify` or that channel. Audited
(`notify.test`). `GET site/health` says which are set up: `alerts: {email, slack, webhook}`.

## Forms and the Inbox

The site's forms post to Markstage on the site's own host names (config.json `siteHosts`), never on the CMS host;
there the rest of Markstage answers `404`. Each form is described in the site's markstage.config `forms` (or
config.json `forms`; docs/CONFIG.md): its fields, the visitor context kept beside them, the spam checks, the daily
limit and the mail. Messages are kept in the data dir, never in the content repo.

`POST <basePath>/forms/<id>` (site host; form-encoded or JSON, at most 64 KB; `multipart/form-data` when the form has a file field, below):

- **Origin** must be `https://` one of `siteHosts` (`403` otherwise, audited `security.origin`).
- **Limits:** at most `perDay` (3) messages a day from one address or for one email address, any case (`429`
  `{status: 429, error: limitMessage}`). The address is the connection's, or the hop a trusted proxy appended
  (`trustProxy`); a posted `ip` is ignored. Spam counts against a cap of 20 a day from one address and 60 a day
  from one network (an IPv4 /24, an IPv6 /64).
- **A flood:** past `perHour` (300) real messages (spam never counts) in an hour, the form is not turned off: a
  message is stored with status `held`, the visitor is answered as usual, nobody is mailed and nothing goes to the
  CRM yet, and the administrators get a `form.held` alert (once an hour per form, audited `forms.held`). Every
  minute, held messages go out oldest first while the hour is under the cap again (status `new`, the team mail, the
  thank-you, the CRM and the lead as for any message, "let through" in the history). Nobody can set `held` by hand;
  a person may still mark a held message handled or spam.
- **Spam:** kept with status `spam` and answered like a real message (`200`), so a bot learns nothing; nobody is
  told or mailed. The reasons (column `spam`): `honeypot`, the hidden field filled in; `no-page`, the form has a
  `started` name but the post has no start time (the page's script always sends one, so the post did not come from
  the page: a script posting straight to the form, Origin forged); `too-fast`, a `started` time less than
  `minSeconds` (3) ago (a start time up to a day ahead of the server's clock is a visitor's clock running fast and
  goes through; further ahead is `no-page`); `no-human`, the form has `human` and the post has no good pass (below),
  the one spam answered `400` instead (see there).
- **The human check** (`human`, opt-in; `kind` `'turnstile'` (Cloudflare), `'recaptcha-v3'` (Google) or `'hcaptcha'`;
  forms/human.mjs): the page shows the vendor's widget with the public `siteKey`, and the widget posts a one-time pass
  as `cf-turnstile-response`, `g-recaptcha-response` or `h-captcha-response` (`human.field`). Before the message is
  stored Markstage asks the vendor (its own fixed address, 5 s at most) with `<env>_SECRET` from the environment
  (`TURNSTILE_SECRET`, `RECAPTCHA_SECRET` or `HCAPTCHA_SECRET` by default) and the visitor's address (hCaptcha also
  gets the site key). No pass, or one the vendor refuses (bad, old, used twice) or one made for another host than
  `siteHosts`, or for another widget action than `human.action`, or (reCAPTCHA v3) a score under `human.minScore`
  (0 is a bot, 1 a person; default 0.5): kept as `no-human` spam, nobody mailed, and answered `400 {error: "Our spam
  check did not go through. Please reload the page and send the form again."}`, never a thank-you, because a real
  visitor may be behind it (a pass that expired while the page slept, a page older than the check, a score that
  was too low); telling a bot so is no help to it, it still needs a pass. A low score's history names the score,
  so the team can tune `minScore`. The check fails shut: the message goes through unchecked ONLY when the vendor is
  unreachable, slow or answering 5xx, or the answer names a fault of ours (`missing-input-secret`, `invalid-input-secret`,
  `invalid-parsed-secret`; `sitekey-secret-mismatch`, `not-using-dummy-passcode` and `internal-error` are a bot's doing as often as ours,
  so they count as a bot), or our secret is missing, wrong, or a vendor
  test secret on a live server, or a reCAPTCHA reply has no score (a key that is not a v3 key); its history then says
  "let through without the human check" and why, and Site health shows it. Every other code, any answer that is not JSON
  or not a clear yes, a 4xx with no code, and a success that names no site (or, for reCAPTCHA, no action) is a bot. The vendor is only asked when nothing else gave the bot
  away, and not at all from an address or network over its day's cap (`429` first). The page's policy for the
  widget comes from `humanCheckSources(kind)` (`@markstage/core/csp`, docs/DEPLOY.md "The human check").
  The secret is never logged, audited or kept; the vendors' own test secrets (Turnstile `1x…AA` passes and `2x…AA`
  fails, hCaptcha `0x` and 40 zeros) work on a local or test server, and on a live one (`production`) they turn the check
  off with "a vendor test secret is set" in the history (they would pass anyone and skip the site and action checks).
  Site health lists each form's check: on, off (no secret) or running a test secret, and how many messages skipped it in
  the last day.
  Threats, each with a test (`test/forms-human.test.mjs`, `test/forms-human-kinds.test.mjs`, core `csp-human.test.mjs`):
  | Threat | What stops it |
  |---|---|
  | The secret leaks (repo, page, logs, answers) | It is read from the environment only; the config refuses a `secret` key and a secret pasted as the site key (hCaptcha's UUID shape, Turnstile's length), and a secret equal to the site key is refused at run time; no message, history line, audit line or answer carries it |
  | A pass sent to the wrong place | The vendor's address is fixed in code, and a redirect is refused, so the secret goes nowhere else |
  | A forged, missing, reused, expired or over-long pass | Refused by the vendor (or never sent to it when empty or over the longest pass): spam |
  | A pass made for another site or form | The answer's host must be one of `siteHosts`, its action the form's `action` |
  | A low-scoring visit (reCAPTCHA v3) | Under `minScore`: spam; no score at all: a set-up slip, let through and said |
  | A vendor outage or a wrong secret | Let through and said (and shown in Site health), so no lead is lost; an attacker cannot cause it |
  | A vendor change, an odd code or a garbage reply used to get past the check | Fails shut: only network errors, timeouts, 5xx and a closed list of codes that are ours (a secret missing or wrong) let a message through; everything else, including a reply over 64 KB or not JSON, is a bot |
  | A vendor test secret left on a live server | `production` turns the check off in words, history and Site health instead of passing everyone silently |
  | A pass for the right site but no action (reCAPTCHA), or an answer with no site | The config must name an `action` for reCAPTCHA v3; an answer naming no site is a failed check |
  | A flood used to cost vendor calls | No call for a post already given away, or from an address or network over its day's cap |
  | The page's policy blocks the widget, or is opened too wide | `humanCheckSources` gives the vendor's own origins (Google's only under `/recaptcha/`), https only |
- **File upload** (a field with `type: 'file'`; forms/files.mjs, forms/multipart.mjs): the visitor's browser posts the
  form as `multipart/form-data`. A form's body may then be 64 KB of text plus each file field's `maxBytes` (5 MB by
  default, 25 MB at most); a form with no file field keeps its 64 KB. Each file field takes one file, whose kind is
  told **from its bytes** (never its name or the Content-Type the browser sent) and must be one of the field's
  `accept` kinds: `pdf`, `docx`, `xlsx`, `pptx`, `png`, `jpg`, `webp`, `gif`, `txt`, and, only when a field names them
  (never by default), `zip`, `doc` and `xls`. A zip is taken only when every file in it is a kind the field takes,
  told from its own bytes and named as that kind (a PDF called `x.pdf`, never `x.hta`), with no archive inside, no
  link, no hidden entry (the zip must be laid out plainly: its entries back to back, each local header saying what the
  directory says, each file matching its CRC), no unsafe name (`..`, a device name, a full-width slash, two names that
  are one on a Mac or Windows disk), at most 1000 files and 100 MB unpacked, and no zip bomb. A Mac's `__MACOSX`
  metadata passes only for files the zip holds. An old Word or Excel file (`doc`, `xls`) is refused with macros,
  embedded or linked objects, a remote template, or fields that run a command or fetch another address. Spreadsheet
  formulas (in `xls` and `xlsx` alike) are not read: a formula that fetches an address, such as `WEBSERVICE`, is not
  refused, and runs only when the file is edited outside Excel's Protected View. Old
  PowerPoint files (`ppt`) are planned for a later release: a form that names `ppt` is refused when the site starts
  ("not available yet"). A zip or old Office file sent to a field that does not name its kind is refused before it is
  opened. Anything else (SVG, HTML, scripts,
  programs, other archives, Office files with macros, ActiveX or programs inside) is answered `400 {fields: {<name>:
  "…: this kind of file is not accepted. Send PDF, Word, …"}}` and nothing is kept. A file is kept as
  `<dataDir>/form-files/<random id>` (mode 0600, the folder 0700, never in the site's repo or web root, never named
  after the visitor's file), with a row (`form_files`: message, field, a cleaned name, the kind, size, sha256). The
  message's field holds the words `brief.pdf (PDF, 1.2 MB)`, which the Inbox, the CSV and the team mail show; the
  name is cleaned (no folders, dots in front, control or direction-changing characters; the extension comes from the
  bytes). The Inbox message detail has `files: [{id, field, name, type, label, size, url}]`, and `GET /inbox/:mid/files/:fid`
  (editors and above) answers the bytes **only as a download**: the type found in the bytes, `Content-Disposition:
  attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `no-store`;
  audited `inbox.file` by id (never the file's name). The team mail says a file is in the Inbox and links the
  message; the file is not mailed. A file is **not scanned for viruses**: the team opens it as it would any
  attachment. Spam keeps no file (a bot's upload is dropped before it is looked at). A file goes with its message: a
  person deleting it, `keepDays`, the 30 days of spam; a file left with no message (a crash) goes at the next hourly
  sweep once it is ten minutes old. A file is also kept for a while, not for ever: after `fileKeepDays` (90 by default)
  the file goes and its message stays, with a line in its history. The backup copies `form-files/` too (docs/OPERATIONS.md). The front server must let
  the body through for each form that takes a file, and only for it (`client_max_body_size` in one `location` per such
  form, docs/DEPLOY.md "Forms"). Past a form's file space, or when the disk is nearly full (under 10% free), a message is
  still kept but WITHOUT its file: the answer says so in plain words (`fileKept: false`, the message ends "We could not
  keep your file right now…"), the field says "(not kept)", the history says why, and the administrators are told.
  On the page: a plain form needs `enctype="multipart/form-data"` and `<input type="file" name="brief" accept=".pdf,.docx">`
  (the browser's `accept` only helps the visitor; the server checks the bytes); a script posts a `FormData` and
  leaves the `Content-Type` to the browser (it adds the boundary).
  Threats, each with a test (`test/forms-files.test.mjs`, `forms-multipart.test.mjs`, `forms-files-server.test.mjs`, `backup.test.mjs`):
  | Threat | What stops it |
  |---|---|
  | A script, page or program sent under a harmless name or Content-Type ("brief.pdf" that is HTML) | The kind is read from the bytes against a short list; the name and the browser's type are ignored; text that starts with markup or `#!` is not "text" |
  | SVG with script, HTML, a program | Not on the list, whatever the form's `accept` says; the config refuses any other kind |
  | A macro Word file, an Office file with embedded objects, ActiveX or a program inside, a template or picture fetched from outside, a zip bomb | Office files are opened only to read every name in the zip (dot-named ones too), the small `.rels` parts (read as XML: character references decoded, attributes read as attributes, UTF-16 by its mark, any part that does not parse is a refusal) and Word's own parts (found by one pass over the tags, the runs of a field joined and character references decoded, so `DD` + `EAUTO` in two runs is caught: a DDE field is refused, so is a field that fetches from another address when opened, `INCLUDEPICTURE`, `INCLUDETEXT`, `INCLUDE`, `LINK` or `IMPORT`, named by the first run of letters of its instruction in any case, and a field inside another field's instruction, whose result would become part of it), never unpacked: `embeddings/`, `oleObject`, `activeX`, `vbaProject`, any `.bin` that is not Office's own printer settings, programs and `../` names are refused; a macro is also found by what its relationship says it is (so another part name does not hide it); a relationship that leaves the file (an attached template, an OLE link, a frame, a sub-document, an external workbook, a picture from a web address) is refused, only a plain hyperlink may; other archives are refused |
  | Path traversal (`../../x`, a null byte, `\`) in the file name | The name is only a label (cleaned); the path is a random id; the id is checked before any file is opened (`../` in the id is a 404) |
  | Opening a file in the editor runs it (XSS, content sniffing) | Served as a download with the type from the bytes, `nosniff`, a sandbox CSP and `no-store`; never inline |
  | A huge upload fills memory | Each form's body limit is its own (64 KB plus its files); a declared size over it is `413` before reading; the text of a multipart post is at most 64 KB together; a size over a field's `maxBytes` is refused; the big posts being read at once may weigh 200 MB in all (`503`, and such a post is not counted against the hour); a body that stalls is cut off after 60 s (`408`) and what was read is dropped at once |
  | A flood fills the disk or the bandwidth | Big posts per address (30 an hour) and per network (120): `429`. Each form keeps at most `fileDayMB` (200) MB of files a day, and one address, and one network (IPv4 /24, IPv6 /64), at most a quarter of it (never less than one largest file); the disk must have 10% free. Past any of them the message is KEPT without its file (never a refusal for a real visitor) and the administrators are told once an hour. Files go after `fileKeepDays` (90), so junk is not kept for ever or copied into every backup |
  | A bad multipart body (no boundary, endless parts, encoded parts, a file in a text field, two files for one field, a file for a form with none) | Strict reader: at most 40 parts, 2 KB of headers, 100-character names; refused `400` in plain words |
  | A refused message leaves its file behind, or a deleted message keeps one | A file is written and hashed before the message's write transaction (so a big write never holds the database lock), listed inside it, and removed if the message is not kept; deleting a message, `keepDays`, `fileKeepDays` and the sweep remove its files |
  | A bot's upload | Spam checks run first: the file of a bot is not looked at and not kept |
  | A visitor guesses a file's address | There is none: only signed-in editors can fetch a file, by message and id; another message's id, a made-up id or a signed-out request is `404` or `401` |
- **Fields:** only the form's own fields are kept (anything else posted is dropped). Text loses control characters,
  one-line fields lose line breaks; `required`, `min`, `max`, `type` (`email`, `tel`: 7 to 15 digits, and a +1 number must have an area code and exchange that can exist; with `format: 'e164'` the international form with a real country code, kept as `+14165550100`, and with `countryField` the country beside it, checked against the code, `url`: http(s))
  `options`, and a text field's named `check` and `noDigits` (docs/CONFIG.md "Forms"; never a pattern of the site's own,
  which one crafted value could hold up) are checked: `400 {status: 400, error, fields: {key: message}}`.
  A form with `variants` (docs/CONFIG.md "Forms") reads the shape of a post from the field named by `variantBy` and checks the
  fields as that shape asks (its `required` list and `min` lengths); a missing or unknown shape is `400` on that field,
  "Form: choose one of footer, quote, exit."
- **Then:** the message is stored, and only then `200 {status: 200, message}` (a page with no script,
  `Sec-Fetch-Mode: navigate`, gets `303` to `thanks`): the answer never waits on mail. Editors and above get a `form.message` notice, and the alert channels carry it: the email is the team mail (every
  field and where the visitor came from, `Reply-To` the visitor, subject `team.subject`). With `reply` (or one set
  in Settings → Forms, below), the visitor gets the thank-you mail through `notify.email`, from the alerts' sender
  name (greeted by name unless the name looks like a link or an address). A team mail that fails is kept on the
  message (`alert: 'failed'`, the reason, its history) and tried again after 5, 15, 60, 240 and 720 minutes, then
  daily, 12 tries in all; Site health counts them (`forms: {alertFailed}`).
- **Place:** with a city database on the server (docs/DEPLOY.md "Forms"), `meta.location` is the approximate place
  of the visitor's address ("Toronto, Ontario, Canada"), looked up when the message comes in; never what was posted.
  Its parts (city, region, country code) are kept beside it for a CRM's own fields (not in the API).
- **CRM:** a form with `crm` (docs/CONFIG.md) also sends each message to Odoo as a lead, after the answer (below,
  "Odoo"). Spam never goes, and nor does anything outside production.
- **Retention** (hourly): messages are kept forever unless the form sets `keepDays`; spam goes after 30 days, and
  the visitor's address and browser are cleared after 30 days (`forms.retention` in the audit with the counts).

The Inbox: every message from the site's forms and the viewer's own alerts in one list (editor and above; owner and
administrator also delete, export and see addresses). A message is `new`, `handled`, `spam` or `held` (by the server, during a flood), can be given to a
person, and gets notes for the team; an alert is `new` until seen (`handled`).

- `GET inbox?q=&kind=message|alert&status=new|handled|spam|held&form=&service=&assignee=<user id>|none&alert=failed&crm=failed&from=&to=&page=`
  → `{items, total, page, pages, perPage: 50, facets: {forms: [{id, label, count}], services: [{value, count}],
  status: {new, handled, spam, held}, alertFailed, crmFailed}, credits}`, newest first. `credits`: the line the city database asks
  to show with its places (DB-IP's: "IP Geolocation by DB-IP (https://db-ip.com), CC BY 4.0"), or null. A message item: `{id, kind: 'message', at, status, form, formLabel, from:
  {name, email}, service, summary, assignee: {id, name} | null, imported: {from: 'wordpress', id} | null, alert: null | 'pending' |
  'sent' | 'none' | 'failed', crm: null | {state: 'pending' | 'sent' | 'failed', name: 'Odoo', leadId, error}}` (`error`: why, when failed); an alert:
  `{id, kind: 'alert', at, status, alertKind, level, link, summary, assignee: null}`. Spam is left out unless asked
  for; `form`, `service`, `assignee`, `alert`, `crm`, `status=spam` and `status=held` list messages only. `q` finds text in the name, email, fields
  and context, and in an alert's words (`%` and `_` are literal). `from` and `to` are days (`2026-10-28`, UTC). `400`
  in words for anything else. The `form.message` alerts are the messages themselves, so they are not listed twice.
- `GET inbox/:id` → the item plus `fields: [{key, label, type, value}]` (in the form's order; a field the form no
  longer has under its own name), `meta: {page, referrer, landing, referringDomain, utmSource, utmMedium,
  utmCampaign, location}` (owner and administrator also get `ip` and `userAgent`), `spam`, `alertTries`, `alertError`,
  `alertNextAt`, `crmTries`, `crmError`, `crmNextAt`, `crmAt`, `notes: [{id, at, by: {id, name}, text}]`, `history: [{at, by: {id, name} | null, change}]` and `version` (`r<n>`; an alert: `seen` or
  `unseen`). `404` for another person's alert.
- `PATCH inbox/:id {status?, assigneeId?, version}`: `409 stale` with `current` when someone changed it meanwhile.
  `assigneeId` is an active editor, administrator or owner (or `null`); they get a `form.assigned` alert. Each change
  goes in the history ("marked it handled", "gave it to Sam") and is audited `inbox.change` `{form, status?: {from,
  to}, assignee?: {from, to}}`, never the message text. On an alert only `status` (seen or not); giving it or spam
  is `400`.
- `POST inbox/:id/notes {text}` (at most 5000 characters) → `201 {id, at, by, text}`; audited `inbox.note`.
- `POST inbox/:id/crm` ("Send to Odoo again"; editor and above): one try now → the message, or `502 crm-failed`
  `{message: "Not sent: …", item}`. `409 sent` when it is in Odoo already, `409 not-for-crm` for a message its form
  did not send (or that came from WordPress: old leads are never sent again). Audited `inbox.crm` `{form, lead}`
  with `ok`.
- `DELETE inbox/:id` (owner, administrator; with its notes and history): audited `inbox.delete` `{form, at, status}`.
- `GET inbox.csv?…the same filters` (owner, administrator): every matching message (`inbox.csv`), columns
  `reference, form, at, status, assigned to`, one per field, the context values, `notes`, `imported from`,
  `imported id`; a cell starting with `=`, `+`, `-` or `@` is made text. Audited `inbox.export` with the count.

The thank-you mail (Settings → Forms; owner, administrator): the site's `forms.<id>.reply` gives the first words; a
change here is kept in `<dataDir>/forms-settings.json` (0600) and wins until it is put back. `GET site/forms` →
`{version, siteName, variables, forms: [{id, label, canReply, reply: {subject, text} | null, fromConfig, changed}]}`;
`PUT site/forms/:id/reply {version, on, subject, text}` (`on: false`: none) and `DELETE site/forms/:id/reply
{version}` (back to the site's own): `409 stale`, `404` for no such form, `400` in words; audited `forms.reply`.

Old WordPress contact messages come in with `markstage-server forms import-wordpress` (docs/DEPLOY.md "Forms").
They are never sent to Odoo: WordPress kept no record of which went (its `wp_contact` table has no such column).

### Odoo

A form with `crm: {kind: 'odoo', source, …}` (docs/CONFIG.md "Forms") sends each message to Odoo as a lead, the way
the old WordPress theme did (`functions.php` `odooInsert`), over XML-RPC (`src/forms/crm.mjs`, `xmlrpc.mjs`):

1. `/xmlrpc/2/common` `authenticate(db, email, password, {})` → the user id.
2. `/xmlrpc/2/object` `execute_kw` `search` on `utm.source` (`name` = `crm.source`), `res.country` (`code` = the
   visitor's country code) and `res.country.state` (`name` = the visitor's region): the first id, or `false`. They
   are looked up, never created, as before. No place: no country or state search.
3. `crm.lead` `create` with the old theme's keys and values:

| Odoo field | Value |
|---|---|
| `name`, `contact_name` | the form's `name` field |
| `email_from` | the form's `email` field |
| `phone` | `crm.phone` (default the `phone` or `number` field) |
| `mobile_country_code` | the visitor's country code from their address (the city file), in capitals, e.g. `CA`; nothing found: empty |
| `description` | `crm.description` (default the first long text): tags out, on one line, HTML-escaped (WordPress's `sanitize_text_field` then `esc_html`) |
| `country_id`, `state_id`, `source_id` | the ids found above, or `false` |
| `city` | the visitor's city from the city database (empty without one) |
| `url`, `referred`, `landing_url`, `refering_domain` | `meta.page`, `meta.referrer`, `meta.landing`, `meta.referringDomain` |
| `is_auto_created` | `true` |

Left out on purpose: the file attachment (the old handler attached a server file named in the request) and its
`res.users` search (its answer was never used). Ids go as numbers and a missing one as `false`; the old code sent
the source id as text and a missing id as `0` or `""`, which Odoo reads the same way.

### Leads for analytics (Skald)

A form with `leads: {kind: 'skald', url, …}` (docs/CONFIG.md "Forms") also tells an analytics tool about each real
message, as a lead, so the tool can count it and join it to the visit (`src/forms/leads.mjs`). Skald only for now,
signed exactly as Skald's own `skald-lead.cjs` signs it:

- `POST <leads.url>` (Skald's lead hook, `https://app.skaldanalytics.com/traffic-hooks/<site>/lead`), JSON, with
  `X-Skald-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
- The lead: `external_ref` (the message's id, so a repeat is never counted twice), `action` (`leads.action`, default
  `contact`), `email` and `name` (the form's fields), `ip` (the visitor's address as Markstage recorded it: the
  connection, or the hop a trusted proxy appended; Skald looks up the country and drops it), `vid` (the visitor id
  the page posted in `leads.vid`, Skald's `skald('id')`, when it is one), `test: true` (when the page posted `1` in
  `leads.test`: a team's own test, which Skald keeps out of its counts).

Spam (the honeypot, no start time, a form sent too fast, no human-check pass) never goes, and nothing goes outside production. It runs after the message
is stored and the visitor answered; a send that fails is tried again like the Odoo push (5, 15, 60, 240, 720 minutes,
then daily; given up after 12 tries). Each outcome is in the message's history ("sent to Skald as a lead", "not sent
to Skald as a lead: …"), `GET /inbox/:mid` has `lead` (how it went), and Site health counts the ones that did not
go. The secret is read from the environment at each send (`SKALD_LEAD_SECRET`; `leads.env` picks another prefix) and
is never written, logged or audited.
`test/odoo.test.mjs` reads the keys out of a verbatim copy of the theme's `$leadData` array
(`test/odoo-lead-data.php.txt`) and checks that the lead the stand-in Odoo gets has those keys and no others, so a
field left out or renamed fails it.

When: after the message is stored and the visitor answered, never in the way of it. It is marked `pending`, then
`sent` with the lead's id (`crm.leadId`; history "sent to Odoo (lead 123)"), or `failed` with the reason in words
(`crmError`), tried again after 5, 15, 60, 240 and 720 minutes, then daily, 12 tries in all (history "not sent to
Odoo: …", then "gave up…"); "Send to Odoo again" tries at once. Site health: `forms.crm: {forms: [{form, label, kind,
name, on, problem}], failed}`.
In the editor's Inbox: a "Not sent to Odoo" mark on the message (why on hover or focus, with a copy icon), the
filter `#/inbox?crm=failed` with its count ("2 messages not sent to Odoo"), and in the message's drawer
(`&open=<id>`) its tries, when it is tried next, why, and "Send to Odoo again", which shows the server's words when it
is refused (`502` "Not sent: …", `409` "It is in Odoo already (lead N)."). Proof: `e2e/inbox-odoo.e2e.mjs`.

The connection is read from the environment at each push, never from a file in the repo: `<env>_URL` (https; http
only on this machine; no sign-in in it), `<env>_DB`, `<env>_EMAIL`, `<env>_PASSWORD`, and `<env>_ENABLE` = `true`
(`env` defaults to `ODOO`: the old theme's names). Without `_ENABLE=true` nothing is marked or sent, as before;
anything else missing fails in words that name the variable. The values are never logged, audited, kept or
answered: an error that quotes one has it replaced by `[hidden]`.

### The browser script

A site's form posts to its own host, `POST /markstage/forms/<id>`, and every site would write the same plumbing around it.
`@markstage/astro/forms` (packages/astro/src/forms.mjs, no framework, no dependency) does it, and the company template
uses it:

```html
<form method="post" action="/markstage/forms/contact" data-markstage-form data-ms-thanks="/thank-you/">
  <label for="n">Name</label><input id="n" name="name" required data-error="Please tell us your name.">
  <label for="e">Email</label><input id="e" name="email" type="email" required data-error="That does not look like an email address.">
  <label for="c">Message</label><textarea id="c" name="comment" required minlength="14" data-error="Please write a little more."></textarea>
  <button type="submit">Send</button>
</form>
<script>import { initForms } from '@markstage/astro/forms'; initForms();</script>
```

- **Fills what the server's checks read:** `started` (the time the form first appeared, so a form in a popup counts from when
  it was shown), where the visitor is (`pageUrl`), where they came from (`referrerURL`, `referrerDomain`, from outside
  the site only), the first page of the visit (`landingURL`) and the UTM tags (`u_source`, `u_medium`, `u_campaign`). The
  first page and its referrer are kept for the visit in `sessionStorage`. Only `utm_*` parameters of an address are passed
  on (the page, the landing page, the referrer): any other query (a token, an email address), the `#part` and a sign-in
  in an address are dropped. A field called `action`, `reset` or `elements` cannot break the script (it reads the form's own
  properties from the prototypes), and a name sent twice (checkboxes, a multiple select) is sent twice. The server keeps the **last** value of a repeated
  name, as it always has: that keeps the usual hidden `no` plus checkbox `yes` pattern working (the box decides). A group
  of choices that must all be kept needs one name per choice (`topic_design`, `topic_build`). These are the default names of the `meta`, `started`
  and `honeypot` settings (docs/CONFIG.md "Forms"); `initForms({ names: {...} })` changes them.
- **The honeypot:** an input called `hp_website` in the markup is hidden from people, keyboard and screen readers; with none,
  the script adds one inside a hidden, `aria-hidden` box (`honeypot: false` turns that off).
- **Checks before sending, in the site's words:** `required`, `type="email"`, `type="tel"` and `minlength`, with the message
  in the field's `data-error` first (the script has plain English ones as a fallback, `words:`). A failing field gets
  `aria-invalid="true"`, its message in a `[data-ms-error="<name>"]` element (made after the field when the markup has
  none) joined to it with `aria-describedby`, and the first problem takes focus. Fields are checked when the form is sent,
  and again as the visitor types once one is marked; not when they leave a field, because a message appearing there
  would move the Send button the visitor is about to press.
- **Posts** form-encoded, or multipart when a file is chosen (a `type: 'file'` field, "File upload" above), with
  `Accept: application/json` and the browser's own `Origin`. The button is disabled and the form `aria-busy` while it
  goes. **The answer is shown in place:** a stored message shows the server's own `message` (from the form's settings) in
  `[data-ms-status]` (a polite `role="status"` live region, made if the markup has none), clears the form and, with
  `data-ms-thanks="/thank-you/"` (or `thanks:`), goes on to that page instead. A field's problem from the server (`fields`)
  is shown by the field like a local one. What is left (the daily limit, a failed bot check, a busy server) is the
  summary, in a `role="alert"`; a lost connection says so plainly (`data-ms-failed` or `words.failed`), and what was
  typed stays.
- **Hooks for what only the site knows:** `beforeSend(body, form)` runs just before the post with the body
  (`FormData` or `URLSearchParams`) and may be async. Use it for a bot check's token (`body.set('g-recaptcha-response',
  await grecaptcha.execute(siteKey, { action: 'contact' }))`; Turnstile and hCaptcha put theirs in the form on their own),
  for a phone picker (`intl-tel-input` and the like: `body.set('phone', iti.getNumber()); body.set('country_code',
  iti.getSelectedCountryData().iso2.toUpperCase())`, for a field with `format: 'e164'` and `countryField: 'country_code'`),
  or for values the site keeps its own way. `onBusy(on, form)` changes the button's words.
- Without the script a form is an ordinary post, and the server answers a page navigation with a redirect to the form's `thanks` page.

Proof: `packages/astro/test/forms.test.mjs` (the plain functions) and `packages/server/e2e/forms-script.e2e.mjs` (a real
browser against a real server: the fields filled, local and server problems, a file and a phone number, the redirect,
a daily limit, a lost connection, a bot's honeypot).
