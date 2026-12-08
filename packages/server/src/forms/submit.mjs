// A visitor sends a form on the site (docs/API-INBOX.md "Forms and the Inbox"): POST <basePath>/forms/<id> on the site's own host names
// (config siteHosts), form-encoded or JSON. Kept in the data dir (never in git), then the team hears of it (a notice
// in the editor and the alert channels: the team mail carries every field, Reply-To the visitor) and the visitor
// gets the thank-you mail. In this order:
//   Origin is one of the site's hosts -> the form exists -> body (64 KB, form or JSON) -> too many from this address
//   or its network today (429) -> spam checks (honeypot, filled in under minSeconds, sent without the page's start
//   time: kept as spam, answered 200 so a bot learns nothing; no good human-check pass: kept as spam, answered 400 "send
//   it again") -> the fields (400 with {fields}) -> too many for this email today (perDay, 429) -> stored ->
//   mails. Past the form's hourly cap (perHour, real messages only) a message is stored as `held`: the visitor is
//   answered as usual, nobody is mailed yet, the administrators hear of it, and retry() lets held messages through
//   once the hour is under the cap again. So a flood never turns the form off for real visitors.
// The visitor's address comes from the connection, or the hop a trusted proxy appended; never from the body.
import { clientIp, readRaw } from '../http.mjs';
import { tx } from '../db.mjs';
import { HttpError, netOf, newId, nowIso } from '../util.mjs';
import { addressOf, sendMail } from '../notify/smtp.mjs';
import { createCrm } from './crm.mjs';
import { createLeads } from './leads.mjs';
import { checkHuman, humanSettingsOf } from './human.mjs';
import { DEFAULT_KEEP_DAYS, createFormFiles, fileBase, fileWords, shareNetOf, sizeWords, sniffFile, FILE_TYPES } from './files.mjs';
import { boundaryOf, parseMultipart } from './multipart.mjs';
import { phoneOf } from './phone.mjs';
import { DIGIT, FIELD_CHECKS } from './config.mjs';

// the same message from the same address again within this long is one message
const SAME_AGAIN_MS = 5 * 60_000;
const MAX_BODY = 64 * 1024;
const MB = 1024 * 1024;
// The limits on uploads (a form with a file field), read when a post comes in. A form's body is its text (64 KB) plus its
// files' own limits, and only a post bigger than 64 KB is counted here, so a visitor who sends text pays nothing.
// postsPerHour: big posts from one address an hour (a network may send four times that); inFlightBytes: what the big
// posts being read at once may weigh in all (each is held in memory until it is stored or refused); readMs: the longest
// a body may take to arrive (a stalled upload is dropped from memory at once); minFreePercent: below this much free
// disk, files are not kept (the message is). Exported so tests can shrink them.
// after refusing an upload, what the visitor is still sending is read (and dropped) for this long, so their browser
// sees the answer, then the connection is closed
const DRAIN_MS = 2000;
export const FILE_LIMITS = { postsPerHour: 30, inFlightBytes: 200 * MB, readMs: 60_000, minFreePercent: 10 };
const DAY = 86_400_000;
// spam is kept too (to look at), so a flood from one address, or from one network (an IPv4 /24, an IPv6 /64: one
// person usually holds a whole /64), is cut off before it is stored
const MAX_PER_IP_DAY = 20;
const MAX_PER_NET_DAY = 60;
// held messages let through per retry() tick (every minute) once the hour is under the cap
const RELEASE_BATCH = 20;
// a team alert that did not go is tried again after these minutes (then once a day), and given up after RETRIES tries:
// the message itself is in the Inbox either way
const BACKOFF_MIN = [5, 15, 60, 240, 720];
const RETRIES = 12;
const EMAIL = /^[^\s<>@,;"()[\]\\]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const PHONE = /^\+?[\d\s().-]{7,20}$/;

/**
 * A North American number must have an area code and an exchange that can exist: neither starts with 0 or 1, neither
 * is N11 (211, 911…), and no area code has 9 in the middle (reserved). Bots make up numbers like +1 (890) 755-9294.
 * Only numbers that are plainly North American are judged; any other passes.
 */
export function nanpOk(v) {
  const digits = String(v).replace(/\D/g, '');
  const raw = String(v).trim();
  // +1…, or 1 and a separator, with ten more digits; or the North American way of writing ten: (NXX) NXX-XXXX. Eleven
  // bare digits starting with 1 are not judged (a Chinese mobile is 1 and ten digits), nor ten bare ones (an Indian one)
  const plusOne = digits.length === 11 && digits[0] === '1' && (/^\+\s*1/.test(raw) || /^1[\s(.-]/.test(raw));
  const written = digits.length === 10 && /^\(\d{3}\)\s*\d{3}[\s.-]?\d{4}$/.test(raw);
  if (!plusOne && !written) return true;
  const ten = digits.slice(-10);
  const area = ten.slice(0, 3);
  const exchange = ten.slice(3, 6);
  const bad = (n) => n[0] === '0' || n[0] === '1' || (n[1] === '1' && n[2] === '1');
  return !bad(area) && area[1] !== '9' && !bad(exchange);
}

/** Spaces and tabs at the end of each line removed, in one pass (a pattern like `[ \t]+$` with the m flag starts over at
 * every space of a long run, which a visitor's 60 000 spaces made take seconds). Lines end at \n, U+2028 and U+2029. */
function trimLineEnds(s) {
  let out = '';
  let run = '';
  for (const c of s) {
    if (c === ' ' || c === '\t') run += c;
    else {
      if (c !== '\n' && c !== '\u2028' && c !== '\u2029') out += run;
      run = '';
      out += c;
    }
  }
  return out;
}

/**
 * Text as it may be kept: no control characters; one line unless it is a long text. Linear in the length of the text,
 * whatever a visitor sends (it runs before the length check, and on the honeypot first).
 */
// Unicode's stream-safe limit: no more than 30 combining marks in a row. A longer run (no real text has one) is cut
// before NFC, whose reordering of marks takes time that grows with the square of the run
const MAX_MARKS = 30;
const MARK = /\p{M}/u;
function capMarkRuns(s) {
  if (!MARK.test(s)) return s;
  let out = '';
  let run = 0;
  for (const c of s) {
    run = MARK.test(c) ? run + 1 : 0;
    if (run <= MAX_MARKS) out += c;
  }
  return out;
}

export function cleanText(v, multiline = false) {
  let s = capMarkRuns(String(v ?? '')).normalize('NFC').replace(/\r\n?/g, '\n');
  s = s.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  // one line: the white space around each line break becomes one space, and blank lines go
  if (!multiline) s = s.split('\n').map((line) => line.trim()).filter((line) => line !== '').join(' ');
  return trimLineEnds(s).trim();
}

/** The field's value, or its problem in plain words. */
export function checkField(f, raw) {
  const v = cleanText(raw, f.type === 'textarea');
  if (!v) return f.required ? { error: `${f.label} is required.` } : { value: '' };
  if (v.length > f.max) return { error: `${f.label} is too long (at most ${f.max} characters).` };
  if (v.length < f.min) return { error: `${f.label} is too short (at least ${f.min} characters).` };
  if (f.type === 'email' && (!EMAIL.test(v) || v.length > 254)) return { error: `${f.label} is not an email address.` };
  if (f.type === 'tel') {
    const digits = v.replace(/\D/g, '').length;
    if (!PHONE.test(v) || digits < 7 || digits > 15 || !nanpOk(v)) return { error: `${f.label} is not a phone number.` };
  }
  if (f.type === 'url') {
    try {
      if (!/^https?:$/.test(new URL(v).protocol)) throw new Error('scheme');
    } catch {
      return { error: `${f.label} is not a web address.` };
    }
  }
  if (f.options && !f.options.includes(v)) return { error: `${f.label}: choose one of the options.` };
  // (after the length check: the value is at most f.max characters, and each check is one class repeated: linear)
  if (f.noDigits && DIGIT.test(v)) return { error: f.error ?? `${f.label} cannot have digits.` };
  if (f.check && !FIELD_CHECKS[f.check].test.test(v)) return { error: f.error ?? `${f.label} ${FIELD_CHECKS[f.check].words}.` };
  return { value: v };
}

/**
 * The posted values: {posted: Map of strings (the last one wins for a repeated name), uploads: Map name -> {filename, data}}.
 * A multipart post may carry files, but only for the form's own file fields, one each, and an empty file part (a browser
 * with no file chosen) is no file. Anything else is refused.
 */
function valuesOf(req, buf, form) {
  const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  const uploads = new Map();
  if (type === 'multipart/form-data') {
    const boundary = boundaryOf(req.headers['content-type']);
    if (!boundary) throw new HttpError(400, 'bad-request', 'The form could not be read.');
    const posted = new Map();
    const fileFields = new Set(form.fields.filter((f) => f.type === 'file').map((f) => f.key));
    let textBytes = 0;
    for (const part of parseMultipart(buf, boundary)) {
      if (part.filename === null) {
        // the text of the form, all of it together, is what a form without files may send
        textBytes += part.data.length + part.name.length;
        if (textBytes > MAX_BODY) throw new HttpError(413, 'too-large', `The text of the form is larger than ${MAX_BODY / 1024} KB.`);
        posted.set(part.name, part.data.toString('utf8'));
        continue;
      }
      if (!fileFields.has(part.name)) throw new HttpError(400, 'bad-request', fileFields.size ? 'That is not a field of this form that takes a file.' : 'This form does not take a file.');
      if (!part.filename && !part.data.length) continue;
      if (uploads.has(part.name)) throw new HttpError(400, 'bad-request', 'Send one file for each file field.');
      uploads.set(part.name, { filename: part.filename, data: part.data });
    }
    return { posted, uploads };
  }
  // a form that takes files may be sent a bigger body, but only as multipart: its text alone is held to the same 64 KB
  if (buf.length > MAX_BODY) throw new HttpError(413, 'too-large', `The text of the form is larger than ${MAX_BODY / 1024} KB.`);
  const text = buf.toString('utf8');
  if (type === 'application/x-www-form-urlencoded' || type === 'text/plain' || !type) return { posted: new Map(new URLSearchParams(text)), uploads };
  if (type === 'application/json') {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'bad-request', 'The form could not be read.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'bad-request', 'The form could not be read.');
    return { posted: new Map(Object.entries(data).filter(([, v]) => ['string', 'number'].includes(typeof v)).map(([k, v]) => [k, String(v)])), uploads };
  }
  throw new HttpError(415, 'unsupported', 'Send the form as a form, as JSON, or as multipart with files.');
}

/** What each file field of a form got: {key: {error} | {file: {name, type, data}} | {none: true}}, from the bytes alone. */
function checkUploads(form, uploads) {
  const out = {};
  for (const f of form.fields.filter((x) => x.type === 'file')) {
    const up = uploads.get(f.key);
    if (!up) {
      out[f.key] = f.required ? { error: `${f.label} is required.` } : { none: true };
      continue;
    }
    if (up.data.length > f.maxBytes) {
      out[f.key] = { error: `${f.label} is too large (at most ${sizeWords(f.maxBytes)}).` };
      continue;
    }
    const kind = sniffFile(up.data, { accept: f.accept });
    if (!kind.type || !f.accept.includes(kind.type)) out[f.key] = { error: `${f.label}: this kind of file is not accepted. Send ${f.accept.map((t) => FILE_TYPES[t].label).join(', ')}.` };
    else out[f.key] = { file: { name: fileBase(up.filename), type: kind.type, data: up.data } };
  }
  return out;
}

/** A name to greet a visitor by: none when it looks like a link or an address (the reply must not carry spam). */
export function greetingName(name) {
  const n = cleanText(name).slice(0, 60);
  if (!n || /https?:|www\.|:\/\/|@|\.[a-z]{2,}\b/i.test(n)) return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
}

const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

export { netOf };

// why a message was put aside, in the words of its history in the Inbox
const SPAM_WORDS = {
  honeypot: () => 'a field people never see was filled in',
  'too-fast': (form) => `sent within ${form.minSeconds} seconds of the page opening`,
  'no-page': () => "sent without the page: the form's start time was missing",
  'no-human': (form, why) => `no good human check: ${why}`,
};

// a visitor's clock may run this far ahead of the server's; further is not a clock, it is a made-up start time
const CLOCK_AHEAD_MS = DAY;
// a post whose human check failed: the visitor is asked to send it again (a real visitor's pass may have expired, or
// their page is older than the check); it is kept as spam all the same
const HUMAN_AGAIN = 'Our spam check did not go through. Please reload the page and send the form again.';

/**
 * Whether the posted values look like a bot, before any outside check: the honeypot filled in; the page's start time
 * missing (the site's script always sends it, so a post without it did not come from the page) or more than a day
 * ahead; or sent sooner than minSeconds after it. A start time up to a day ahead of this server's clock is a
 * visitor's clock running fast, not a bot: let through, never 'too-fast' (a real lead must not be lost to a wrong
 * clock).
 */
export function spamOf(form, posted, now) {
  if (form.honeypot && cleanText(posted.get(form.honeypot))) return 'honeypot';
  if (!form.started) return null;
  const raw = cleanText(posted.get(form.started));
  const started = raw ? Number(raw) : NaN;
  if (!Number.isFinite(started) || started <= 0 || started - now > CLOCK_AHEAD_MS) return 'no-page';
  const took = now - started;
  return took >= 0 && took < form.minSeconds * 1000 ? 'too-fast' : null;
}

// what the visitor is told when their message was kept but its file was not
const FILES_DROPPED = 'We could not keep your file right now, so please send it another way or try again tomorrow.';
const TEST_WORDS = 'Test form: not sent. This is not the live site; the message is kept here and nobody was mailed.';

export function createFormSubmit(app, deps = {}) {
  const { db, config, clock, audit } = app;
  // a form with crm: its messages also go to Odoo, after they are stored (forms/crm.mjs)
  const crm = createCrm(app, deps.crm);
  // a form with leads: its real messages also go to an analytics tool as leads, after they are stored (forms/leads.mjs)
  const leads = createLeads(app, deps.leads);
  // a form with human: Cloudflare is asked about the page's pass before the message is stored (forms/human.mjs)
  const human = { env: process.env, fetchImpl: fetch, ...deps.human };
  // a form with a file field: the files it was sent, kept in the data dir (forms/files.mjs)
  const files = createFormFiles(app);
  const forms = () => app.config.forms ?? {};
  const siteName = typeof config.siteName === 'string' && config.siteName.trim() ? config.siteName.trim() : 'the site';
  const origins = new Set(config.siteHosts.flatMap((h) => [`https://${h}`, ...(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h) ? [`http://${h}`] : [])]));
  const route = new RegExp(`^${config.basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/forms/([a-z][a-z0-9-]{0,39})/?$`);

  // what the big posts being read now weigh together (declared sizes, held in memory until each is stored or refused)
  let readingBytes = 0;
  /** The most a form's post may weigh: its text, and each file field's own limit. */
  const bodyLimit = (form) => MAX_BODY + form.fields.reduce((n, f) => n + (f.type === 'file' ? f.maxBytes : 0), 0);
  /**
   * The body of a post. A form with files may get a big one, which is held to its limits first: a declared size over the
   * form's limit (413), room in the memory budget for it (503), big posts per address and per network an hour (429; a post
   * the budget refused is not counted), and the time it takes to arrive (408, and what arrived is dropped at once). The
   * caller closes the connection after answering a refusal (`closeAfter`).
   */
  async function bodyOf(req, form, ctx, closeAfter) {
    const limit = bodyLimit(form);
    const declared = Number(req.headers['content-length']);
    const big = limit > MAX_BODY && !(declared <= MAX_BODY);
    if (!big) return readRaw(req, limit);
    closeAfter.yes = true;
    if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too-large', `The request is larger than ${Math.round(limit / 1024)} KB.`);
    const reserve = Number.isFinite(declared) ? declared : limit;
    if (readingBytes + reserve > FILE_LIMITS.inFlightBytes) throw new HttpError(503, 'busy', 'The form is busy with other files right now. Please try again in a minute.');
    if (ctx.ip) {
      const net = netOf(ctx.ip);
      const hour = 3_600_000;
      const over = app.cluster.hits.take('forms.upload', ctx.ip, hour, FILE_LIMITS.postsPerHour) || (net && app.cluster.hits.take('forms.upload.net', net, hour, FILE_LIMITS.postsPerHour * 4));
      if (over) throw new HttpError(429, 'too-many', 'Too many files were sent from your connection. Please try again later.');
    }
    readingBytes += reserve;
    try {
      return await readRaw(req, limit, { timeoutMs: FILE_LIMITS.readMs });
    } finally {
      readingBytes -= reserve;
    }
  }

  /** Why a message's files are not kept (the form's, this address's or this network's file space, the disk), or null. */
  function fileRoom(form, ip, bytes, now) {
    const since = nowIso(now - DAY);
    const day = form.fileDayMB * MB;
    const biggest = Math.max(...form.fields.filter((f) => f.type === 'file').map((f) => f.maxBytes));
    // one address, or one network (an IPv4 /24, an IPv6 /48), may use a quarter of the day's space (and always room for one file of the biggest size)
    const share = Math.max(Math.floor(day / 4), biggest);
    if (files.freeShare() < FILE_LIMITS.minFreePercent / 100) return 'the server\'s disk is nearly full';
    if (files.bytesSince(form.id, since) + bytes > day) return `the form's ${form.fileDayMB} MB of file space for the day is used up`;
    if (ip) {
      if (files.bytesFrom(form.id, since, ip) + bytes > share) return 'this address has used its share of the day\'s file space';
      const net = shareNetOf(ip);
      if (net && files.bytesFromNet(form.id, since, net) + bytes > share) return 'this network has used its share of the day\'s file space';
    }
    return null;
  }

  const count = (sql, ...args) => Number(db.prepare(sql).get(...args).n);
  const testOnly = config.environment ? !config.environment.production : false;
  /** Real messages (never spam; held ones count, they are real) of this form stored in the last hour. */
  const hourCount = (form, now) => count("SELECT COUNT(*) AS n FROM form_messages WHERE form = ? AND status != 'spam' AND at > ?", form.id, nowIso(now - DAY / 24));
  /** Messages (spam too) from the visitor's network today. */
  const netCount = (ip, since) => {
    const net = netOf(ip);
    if (!net) return 0;
    return db.prepare('SELECT ip FROM form_messages WHERE at > ? AND ip IS NOT NULL').all(since).filter((r) => netOf(r.ip) === net).length;
  };
  // the administrators hear once an hour per form that its messages are being held (once across every server process)

  /** The team mail: every field and where the visitor came from; replying answers the visitor. */
  function teamMail(form, row, values, meta) {
    const lines = form.fields.filter((f) => values[f.key]).map((f) => (f.type === 'textarea' ? `${f.label}:\n${values[f.key]}\n` : `${f.label}: ${values[f.key]}`));
    const where = [['Sent from', meta.page], ['Came from', meta.referrer], ['Landing page', meta.landing], ['Referring domain', meta.referringDomain], ['UTM source', meta.utmSource], ['UTM medium', meta.utmMedium], ['UTM campaign', meta.utmCampaign], ['Location (approximate)', meta.location]].filter(([, v]) => v);
    const name = values[form.name] || values[form.email] || 'a visitor';
    const attached = form.fields.some((f) => f.type === 'file' && values[f.key]);
    return {
      subject: fill(form.team.subject, { name, form: form.label, siteName }),
      text: [`${form.label} form on ${config.siteUrl ?? siteName}`, '', ...lines, ...(attached ? ['', 'The file is in the Inbox: sign in to download it. It was not scanned for viruses.'] : []), '', ...where.map(([k, v]) => `${k}: ${v}`), `When: ${row.at}`].join('\n'),
      replyTo: values[form.email] || null,
    };
  }

  const notice = (form, values) => {
    const who = (form.name && values[form.name]) || (form.email && values[form.email]) || 'a visitor';
    const first = cleanText(form.fields.filter((f) => f.type === 'textarea').map((f) => values[f.key]).find(Boolean) ?? '').slice(0, 140);
    return `New ${form.label} form message from ${who}.${first ? ` “${first}”` : ''}`;
  };

  /** The form's hourly cap is reached: tell the administrators (once an hour per form). */
  function tellHeld(form, now) {
    if (!app.cluster.hits.once('forms.held', form.id, DAY / 24, now)) return;
    audit.log(null, 'forms.held', { target: `form.${form.id}`, ok: false, detail: { perHour: form.perHour } });
    app.notices.tell({ kind: 'form.held', level: 'warn', text: `The ${form.label} form got more than ${form.perHour} messages in an hour. New ones are kept in the Inbox as held (nobody is mailed, nothing goes to the CRM) and let through once the hour calms down. Check the Inbox for spam that got past the checks.`, link: `#/inbox?status=held`, to: 'administrators' });
  }

  /** A message's files were not kept (file space or disk): tell the administrators (once an hour per form). */
  function tellFilesFull(form, now, why) {
    if (!app.cluster.hits.once('forms.filesfull', form.id, DAY / 24, now)) return;
    audit.log(null, 'forms.files-full', { target: `form.${form.id}`, ok: false, detail: { fileDayMB: form.fileDayMB } });
    app.notices.tell({ kind: 'form.held', level: 'warn', text: `A ${form.label} form message came with a file that was not kept: ${why}. The message itself is in the Inbox, and the visitor was told to send the file another way. Check the Inbox for spam, or raise fileDayMB.`, link: `#/inbox`, to: 'administrators' });
  }

  /** A stored real message goes out: the team alert and thank-you mail, then the CRM and the lead. */
  function deliver(form, row, values, meta, lead) {
    try {
      alertTeam(form, row, values, meta);
      void reply(form, values);
    } catch (err) {
      console.error(`[markstage] form ${form.id}: the team was not told of ${row.id}: ${err?.stack ?? err}`);
      alertResult(row.id, [{ channel: 'email', ok: false, detail: err?.message ?? String(err) }]);
    }
    // to the CRM after the answer is settled: its outcome is kept on the row, never the visitor's concern
    if (crm.mark(form, row.id)) setImmediate(() => void crm.push(row.id).catch((e) => console.error(`[markstage] form ${form.id}: the CRM push of ${row.id} failed: ${e?.message ?? e}`)));
    // the lead for analytics, likewise
    if (lead && leads.mark(form, row.id, lead)) setImmediate(() => void leads.push(row.id).catch((e) => console.error(`[markstage] form ${form.id}: the lead of ${row.id} was not sent: ${e?.message ?? e}`)));
  }

  /** Held messages, oldest first, go out while the form's hour is under its cap. Returns how many went. */
  function releaseHeld() {
    let n = 0;
    const now = clock();
    for (const form of Object.values(forms())) {
      const held = db.prepare("SELECT * FROM form_messages WHERE form = ? AND status = 'held' ORDER BY at, rowid LIMIT ?").all(form.id, RELEASE_BATCH);
      if (!held.length) continue;
      // the held rows themselves count in the hour: the hour is calm once the real ones that went out are under the cap
      const went = count("SELECT COUNT(*) AS n FROM form_messages WHERE form = ? AND status NOT IN ('spam', 'held') AND at > ?", form.id, nowIso(now - DAY / 24));
      let room = form.perHour - went;
      for (const row of held) {
        if (room-- <= 0) break;
        const meta = JSON.parse(row.meta);
        const { lead = null, ...rest } = meta;
        const at = nowIso(now);
        db.prepare("UPDATE form_messages SET status = 'new', meta = ?, rev = rev + 1 WHERE id = ? AND status = 'held'").run(JSON.stringify(rest), row.id);
        db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(row.id, at, 'let through: the hour is under the limit again; the team is told now');
        deliver(form, { id: row.id, at: row.at }, JSON.parse(row.fields), rest, lead);
        n++;
      }
    }
    return n;
  }

  /** Tell the team (a notice, and the team mail through the alert channels); the mail's outcome is kept on the row. */
  function alertTeam(form, row, values, meta) {
    const mailed = Boolean(config.notify?.email);
    if (mailed) db.prepare("UPDATE form_messages SET alert = 'pending' WHERE id = ?").run(row.id);
    app.notices.tell({ kind: 'form.message', level: 'info', text: notice(form, values), link: `#/inbox?open=${row.id}`, to: 'editors', mail: teamMail(form, row, values, meta), onSent: mailed ? (r) => alertResult(row.id, r) : null });
  }

  /** Keep how the team mail went: sent, nobody to mail, or failed (tried again later, with the reason). */
  function alertResult(id, results) {
    const r = results.find((x) => x.channel === 'email');
    const m = db.prepare('SELECT alert, alert_tries FROM form_messages WHERE id = ?').get(id);
    if (!m) return;
    const at = nowIso(clock());
    if (!r || r.ok) {
      db.prepare('UPDATE form_messages SET alert = ?, alert_next_at = NULL, alert_error = NULL WHERE id = ?').run(r ? 'sent' : 'none', id);
      if (r && m.alert === 'failed') db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(id, at, `the team alert went out (try ${m.alert_tries + 1})`);
      return;
    }
    const tries = m.alert_tries + 1;
    const wait = tries >= RETRIES ? null : (BACKOFF_MIN[tries - 1] ?? 1440) * 60_000;
    db.prepare("UPDATE form_messages SET alert = 'failed', alert_tries = ?, alert_next_at = ?, alert_error = ? WHERE id = ?").run(tries, wait === null ? null : nowIso(clock() + wait), String(r.detail).slice(0, 500), id);
    if (m.alert !== 'failed') db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(id, at, `the team alert was not sent: ${String(r.detail).slice(0, 200)}`);
    if (wait === null) db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(id, at, `gave up sending the team alert after ${tries} tries`);
  }

  /** Send again the team mails and CRM pushes that failed and are due (every minute). Returns how many were tried. */
  async function retry() {
    const pushed = (await crm.retry()) + (await leads.retry());
    return pushed + (await retryMail()) + releaseHeld();
  }

  async function retryMail() {
    const n = config.notify;
    if (!n?.email || !app.alerts) return 0;
    const due = db.prepare("SELECT * FROM form_messages WHERE alert = 'failed' AND alert_next_at IS NOT NULL AND alert_next_at <= ? ORDER BY at LIMIT 20").all(nowIso(clock()));
    for (const row of due) {
      const form = forms()[row.form];
      const values = JSON.parse(row.fields);
      const emails = app.notices.mailTo('form.message');
      // the form left the config: its words are the fields as they are
      const f = form ?? { id: row.form, label: row.form, name: 'name', email: 'email', fields: Object.keys(values).map((key) => ({ key, label: key, type: 'text' })), team: { subject: '{siteName}: a message from {name} ({form})' } };
      const results = await app.alerts.send({ kind: 'form.message', level: 'info', text: notice(f, values), link: `#/inbox?open=${row.id}`, at: row.at, mail: teamMail(f, row, values, JSON.parse(row.meta)) }, { emails, slack: false, webhook: false }, { only: 'email' });
      alertResult(row.id, results);
    }
    return due.length;
  }

  async function reply(form, values) {
    const to = values[form.email];
    const mail = config.notify?.email;
    const r = app.formSettings ? app.formSettings.replyOf(form) : form.reply;
    if (!r || !to || !mail) return;
    const vars = { name: greetingName(values[form.name]), siteName };
    const text = fill(r.text, vars).replace(/^Hi ,/m, 'Hi,');
    // from the name set in Settings → Alerts, as the team's alerts are
    const sender = app.alertRules?.senderName();
    try {
      await sendMail({ ...mail, from: sender ? `${sender} <${addressOf(mail.from)}>` : mail.from, to: [to], subject: fill(r.subject, vars), text });
    } catch (e) {
      console.error(`[markstage] the thank-you mail for a ${form.id} form message was not sent: ${e.message}`);
    }
  }

  function answer(req, res, status, body, form) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    // a plain HTML form (no script): on to the thank-you page, or the problem in plain words
    if (req.headers['sec-fetch-mode'] === 'navigate') {
      if (status === 200 && form?.thanks) {
        res.statusCode = 303;
        res.setHeader('Location', form.thanks);
        return res.end();
      }
      res.statusCode = status;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end(`${body.message ?? body.error}\n\nGo back to the page to ${status === 200 ? 'continue' : 'try again'}.`);
    }
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ status, ...body }));
  }

  /** Handle a request on a site host; false when it is not a form post (the caller answers it). */
  async function handle(req, res, url) {
    const m = route.exec(url.pathname);
    if (!m) return false;
    const ctx = { user: null, ip: clientIp(req, config.trustProxy), userAgent: String(req.headers['user-agent'] ?? '') };
    const form = forms()[m[1]];
    const closeAfter = { yes: false };
    // files written by the write transaction below: removed again unless it committed
    const written = [];
    let committed = false;
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'Send the form with POST.');
      if (!origins.has(String(req.headers.origin ?? ''))) {
        audit.log(ctx, 'security.origin', { ok: false, target: `form.${m[1]}`, detail: { origin: req.headers.origin ?? null } });
        throw new HttpError(403, 'forbidden', 'This form can only be sent from the site.');
      }
      if (!form) throw new HttpError(404, 'not-found', 'There is no such form.');
      const { posted, uploads } = valuesOf(req, await bodyOf(req, form, ctx, closeAfter), form);
      const now = clock();
      // spam: kept aside (as far as it can be read), answered as if it went through. The human check asks Cloudflare,
      // so it runs here, outside the write transaction, and only when nothing else gave the bot away
      let spam = spamOf(form, posted, now);
      let spamWhy = '';
      let unchecked = null;
      // over the day's caps already: no call to Cloudflare (read here, counted again in the transaction below)
      const overCap = () => {
        const since = nowIso(now - DAY);
        return ctx.ip && (count('SELECT COUNT(*) AS n FROM form_messages WHERE ip = ? AND at > ?', ctx.ip, since) >= MAX_PER_IP_DAY || netCount(ctx.ip, since) >= MAX_PER_NET_DAY);
      };
      if (!spam && form.human && overCap()) throw new HttpError(429, 'too-many', form.limitMessage);
      if (!spam && form.human) {
        const h = await checkHuman(form.human, posted.get(form.human.field), { ip: ctx.ip, hosts: config.siteHosts, env: human.env, fetchImpl: human.fetchImpl, production: !testOnly });
        if (h.verdict === 'bot') [spam, spamWhy] = ['no-human', h.why];
        else if (h.verdict === 'unchecked') unchecked = h.why;
      }
      // a form with variants: which shape this post is, from the value of one field, and the fields as that shape asks for
      // them (its own required list and lengths). A shape the form does not have is refused, naming the choices
      let variantError = null;
      let fields = form.fields;
      if (form.variants) {
        const chosen = cleanText(posted.get(form.variantBy));
        const v = Object.hasOwn(form.variants, chosen) ? form.variants[chosen] : null;
        if (!v) variantError = `${form.fields.find((x) => x.key === form.variantBy).label}: choose one of ${Object.keys(form.variants).join(', ')}.`;
        else fields = form.fields.map((f) => ({ ...f, required: v.required ? v.required.includes(f.key) : f.required, min: v.min[f.key] ?? f.min }));
      }
      // each file field's file, from its bytes (a bot's is not looked at, and none of it is kept)
      const checked = spam ? {} : checkUploads({ fields }, uploads);
      const kept = Object.entries(checked).filter(([, c]) => c.file);
      // the form's, this address's and this network's file space, and the disk: past any of them the message is kept
      // WITHOUT its file, and the visitor is told so (a real visitor is never turned away because of someone else's files)
      let droppedWhy = null;
      if (kept.length) droppedWhy = fileRoom(form, ctx.ip, kept.reduce((n, [, c]) => n + c.file.data.length, 0), now);
      if (droppedWhy) for (const [key, c] of kept) checked[key] = { dropped: c.file };
      // the fields, as the form (or the variant) asks for them, BEFORE anything is written to the disk: a message that will
      // be refused costs no file
      const values = {};
      const problems = {};
      // phone numbers in international form, and the countries beside them (forms/phone.mjs)
      const phones = {};
      const countryOf = new Map();
      for (const f of fields) {
        if (f.format !== 'e164') continue;
        phones[f.key] = phoneOf(f, posted.get(f.key), f.countryField ? posted.get(f.countryField) : '');
        if (f.countryField) countryOf.set(f.countryField, f.key);
      }
      for (const f of fields) {
        if (f.format === 'e164') {
          const r = phones[f.key];
          if (r.error && !spam) problems[f.key] = r.error;
          values[f.key] = r.value ?? cleanText(posted.get(f.key)).slice(0, f.max);
          continue;
        }
        if (countryOf.has(f.key)) {
          const r = phones[countryOf.get(f.key)];
          if (r.countryError && !spam) problems[f.key] = r.countryError;
          else if (!r.country && f.required && !spam && !r.error) problems[f.key] = `${f.label} is required.`;
          values[f.key] = r.country ?? '';
          continue;
        }
        if (f.type === 'file') {
          const c = checked[f.key];
          if (c?.error) problems[f.key] = c.error;
          values[f.key] = c?.file ? fileWords(c.file.name, c.file.type, c.file.data.length) : c?.dropped ? fileWords(c.dropped.name, c.dropped.type, c.dropped.data.length, false) : '';
          continue;
        }
        const r = checkField(f, posted.get(f.key));
        if (r.error && !spam) problems[f.key] = r.error;
        values[f.key] = r.value ?? cleanText(posted.get(f.key), f.type === 'textarea').slice(0, f.max);
      }
      if (variantError && !spam) problems[form.variantBy] = variantError;
      if (Object.keys(problems).length) throw new HttpError(400, 'invalid', Object.values(problems)[0], { fields: problems });
      const email = form.email ? values[form.email] || null : null;
      // and the caps the transaction checks again, read here too, so a refused message writes no file
      if (!spam) {
        const since = nowIso(now - DAY);
        if (overCap()) throw new HttpError(429, 'too-many', form.limitMessage);
        if (count("SELECT COUNT(*) AS n FROM form_messages WHERE form = ? AND status != 'spam' AND at > ? AND (ip = ? OR (? IS NOT NULL AND email = ?))", form.id, since, ctx.ip, email, email) >= form.perDay) throw new HttpError(429, 'too-many', form.limitMessage);
      }
      // written and hashed here, before the write transaction (a big write never holds the database's lock): the
      // transaction only lists them, and what is not kept is removed again below
      const staged = [];
      for (const [field, c] of Object.entries(checked)) {
        if (!c.file) continue;
        const row = files.write({ form: form.id, field, name: c.file.name, type: c.file.type, data: c.file.data, at: nowIso(now) });
        staged.push(row);
        written.push(row.id);
      }
      // the counts and the store are one write transaction: two server processes (or two quick posts) cannot both
      // pass a limit with one message left (docs/SCALING.md)
      const out = tx(db, () => {
        const since = nowIso(now - DAY);
        if (ctx.ip && count('SELECT COUNT(*) AS n FROM form_messages WHERE ip = ? AND at > ?', ctx.ip, since) >= MAX_PER_IP_DAY) throw new HttpError(429, 'too-many', form.limitMessage);
        if (ctx.ip && netCount(ctx.ip, since) >= MAX_PER_NET_DAY) throw new HttpError(429, 'too-many', form.limitMessage);

        if (!spam) {
          const seen = count("SELECT COUNT(*) AS n FROM form_messages WHERE form = ? AND status != 'spam' AND at > ? AND (ip = ? OR (? IS NOT NULL AND email = ?))", form.id, since, ctx.ip, email, email);
          if (seen >= form.perDay) throw new HttpError(429, 'too-many', form.limitMessage);
        }
        const meta = {};
        for (const [k, key] of Object.entries(form.meta)) {
          const v = cleanText(posted.get(key)).slice(0, 2000);
          if (v) meta[k] = v;
        }
        // where the visitor is, roughly: from their address and the city file here (never what the browser says)
        const where = spam ? null : app.geo?.where(ctx.ip);
        if (where) meta.location = where.place;
        // the place's parts, for a CRM's own fields (city, state by name, country by code)
        const place = where && (where.city || where.region || where.countryCode) ? JSON.stringify({ city: where.city, region: where.region, countryCode: where.countryCode }) : null;
        // the lead for analytics: the visitor id and the test mark are posted values, kept with the send
        const lead = form.leads ? { vid: form.leads.vid ? cleanText(posted.get(form.leads.vid)).slice(0, 200) : null, test: form.leads.test ? cleanText(posted.get(form.leads.test)) === '1' : false } : null;
        // past the form's hourly cap (real messages only) the message is held: stored, the visitor answered, nobody
        // mailed until the hour calms down (releaseHeld)
        const held = !spam && !testOnly && hourCount(form, now) >= form.perHour;
        // the same message again from the same place within a few minutes (a double click, a retry): kept once, the
        // visitor thanked again (QA pass 2, N12)
        if (!spam) {
          const again = db.prepare("SELECT id FROM form_messages WHERE form = ? AND ip IS ? AND fields = ? AND at > ? AND status != 'spam' ORDER BY at DESC LIMIT 1").get(form.id, ctx.ip, JSON.stringify(values), nowIso(now - SAME_AGAIN_MS));
          if (again) {
            db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(again.id, nowIso(now), 'sent again from the site within a few minutes: kept once');
            return { again: true };
          }
        }
        const row = { id: newId('fm'), at: nowIso(now) };
        db.prepare('INSERT INTO form_messages (id, form, at, status, name, email, service, fields, meta, ip, user_agent, spam, place) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
          row.id, form.id, row.at, spam ? 'spam' : held ? 'held' : 'new', form.name ? values[form.name] || null : null, email, form.service ? values[form.service] || null : null, JSON.stringify(values), JSON.stringify(held && lead ? { ...meta, lead } : meta), ctx.ip, ctx.userAgent.slice(0, 300) || null, spam, place,
        );
        // the files, listed with the message (written above): a failure from here undoes the message, and the files are removed below
        for (const f of staged) files.record(row.id, { ...f, at: row.at });
        if (droppedWhy) db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(row.id, row.at, `the file was not kept: ${droppedWhy}`);
        db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(row.id, row.at, spam ? `put aside as spam (${SPAM_WORDS[spam](form, spamWhy)})` : held ? `held: the form got more than ${form.perHour} messages in an hour; the team is told once it calms down` : 'sent from the site');
        if (unchecked) db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(row.id, row.at, `let through without the human check: ${unchecked}`);
        return { row, held, values, meta, lead };
      });
      committed = true;
      if (out.again) {
        files.undo(written);
        answer(req, res, 200, testOnly ? { message: TEST_WORDS, test: true } : { message: form.message }, testOnly ? null : form);
        return true;
      }
      if (droppedWhy) tellFilesFull(form, now, droppedWhy);
      const { row, held, meta, lead } = out;
      // stored: from here on the visitor's answer is a success, whatever the mail does
      if (held) tellHeld(form, now);
      else if (!spam && testOnly) {
        // outside production: kept in this environment's Inbox, nobody mailed, no thank-you (env/config.mjs)
        db.prepare("UPDATE form_messages SET alert = 'none' WHERE id = ?").run(row.id);
        db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(row.id, row.at, `a test form on ${config.environment.name}: nobody was mailed`);
        app.notices.tell({ kind: 'form.message', level: 'info', text: `Test form on ${config.environment.name}: ${notice(form, values)}`, link: `#/inbox?open=${row.id}`, to: 'editors', editorOnly: true });
      } else if (!spam) deliver(form, row, values, meta, lead);
      // kept as spam, but a real visitor may be behind it (an expired pass, a page older than the check): never a
      // thank-you for a message nobody will read
      if (spam === 'no-human') throw new HttpError(400, 'human-check', HUMAN_AGAIN);
      answer(req, res, 200, testOnly ? { message: TEST_WORDS, test: true } : { message: droppedWhy ? `${form.message} ${FILES_DROPPED}` : form.message, ...(droppedWhy ? { fileKept: false } : {}) }, testOnly ? null : form);
    } catch (e) {
      if (!(e instanceof HttpError)) {
        console.error(`[markstage] form ${m[1]}:`, e?.stack ?? e);
        e = new HttpError(500, 'server-error', 'Something went wrong. Please try again later.');
      }
      if (!committed) files.undo(written);
      if (e.status === 413) req.resume();
      // a refused upload is not kept: the connection closes shortly after the answer is out
      if (closeAfter.yes && e.status !== 200) {
        // (no `Connection: close`: that makes Node cut the socket at once, and the visitor's browser would see a reset instead of the answer)
        req.resume();
        res.once('finish', () => setTimeout(() => req.destroy(), DRAIN_MS).unref());
      }
      answer(req, res, e.status, { error: e.message, ...(e.extra?.fields ? { fields: e.extra.fields } : {}) }, form);
    }
    return true;
  }

  /**
   * Retention: messages are kept forever unless their form sets keepDays (a form no longer in the config: kept);
   * spam goes after 30 days, and the visitor's address and browser are cleared after 30 days.
   */
  function sweep() {
    const now = clock();
    const month = nowIso(now - 30 * DAY);
    let gone = 0;
    // a message's files go with it (the disk first, then the message)
    for (const f of Object.values(forms())) {
      if (!f.keepDays) continue;
      files.removeWhere('form = ? AND at < ?', f.id, nowIso(now - f.keepDays * DAY));
      gone += Number(db.prepare('DELETE FROM form_messages WHERE form = ? AND at < ?').run(f.id, nowIso(now - f.keepDays * DAY)).changes);
    }
    files.removeWhere("status = 'spam' AND at < ?", month);
    gone += Number(db.prepare("DELETE FROM form_messages WHERE status = 'spam' AND at < ?").run(month).changes);
    // a file is kept for a while, not for ever (the form's fileKeepDays, 90 by default); its message stays
    // (for every form that has files, also one that is no longer in the config: it keeps the default)
    for (const { form: id } of db.prepare('SELECT DISTINCT form FROM form_files').all()) {
      const days = forms()[id]?.fileKeepDays ?? DEFAULT_KEEP_DAYS;
      for (const r of files.expire(id, nowIso(now - days * DAY))) db.prepare('INSERT INTO form_events (message_id, at, change) VALUES (?, ?, ?)').run(r.message_id, nowIso(now), `the file ${r.name}.${r.type} was removed after ${days} days (fileKeepDays)`);
    }
    // and what no message holds any more (a file left by a crash)
    files.sweep(now);
    const cleared = Number(db.prepare('UPDATE form_messages SET ip = NULL, user_agent = NULL WHERE at < ? AND (ip IS NOT NULL OR user_agent IS NOT NULL)').run(month).changes);
    if (gone || cleared) audit.log(null, 'forms.retention', { detail: { deleted: gone, cleared } });
    return { deleted: gone, cleared };
  }

  /** For Site health: each form with a human check, whether it can run here, and how many messages skipped it in a day. */
  function humanStatus(now = clock()) {
    return Object.values(forms()).filter((f) => f.human).map((f) => {
      const s = humanSettingsOf(f.human, human.env, { production: !testOnly });
      const skipped = count("SELECT COUNT(*) AS n FROM form_events e JOIN form_messages m ON m.id = e.message_id WHERE m.form = ? AND e.change LIKE 'let through without the human check%' AND e.at > ?", f.id, nowIso(now - DAY));
      return { form: f.id, label: f.label, kind: f.human.kind, state: s.on ? 'on' : s.reason === 'test-secret' ? 'test-secret' : 'off', reason: s.reason, problem: s.problem, skipped24h: skipped };
    });
  }

  return { handle, sweep, retry, releaseHeld, crm, leads, files, humanStatus };
}
