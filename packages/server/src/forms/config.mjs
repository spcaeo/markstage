// The site's forms (docs/API-INBOX.md "Forms and the Inbox"): what a visitor may send, what is kept, and the mail it sends. From the
// site's markstage.config `forms`, or config.json `forms` for a site without one; the site's own wins.
//   forms: {
//     contact: {
//       label: 'Contact',
//       fields: { name: { label, type?: 'text'|'email'|'tel'|'textarea'|'url', required?, min?, max?, options? } },
//       name: 'name', email: 'email',          the fields that are the sender's name and address
//       service: 'service_type',               the field the Inbox filters by (what was asked about)
//       meta: { page: 'pageUrl', referrer: 'referrerURL', utmSource: 'u_source', … },   visitor context
//       honeypot: 'hp_website', started: 'started', minSeconds: 3,
//       perDay: 3, limitMessage: '…', message: '…', thanks: '/thank-you/',
//       reply: { subject, text },              the thank-you mail to the visitor ({name}, {siteName}); none if absent
//       team: { subject },                     the team mail's subject ({name}, {form}, {siteName})
//       keepDays: 1095,                         opt-in: messages older than this are deleted (none: kept forever)
//       crm: { kind: 'odoo', env: 'ODOO', source: 'Example Website', phone: 'number', description: 'comment' },
//                                           opt-in: each message also goes to Odoo as a lead (forms/crm.mjs); its
//                                           address and sign-in come from the environment (<env>_URL, _DB, _EMAIL,
//                                           _PASSWORD, and _ENABLE=true), never from a file in the repo
//       leads: { kind: 'skald', url: 'https://app.skaldanalytics.com/traffic-hooks/<site>/lead', action: 'contact',
//                env: 'SKALD_LEAD', vid: 'skald_vid', test: 'skald_test' },
//                                           opt-in: each real message also goes to an analytics tool as a lead
//                                           (forms/leads.mjs), signed with <env>_SECRET from the environment; vid and
//                                           test name posted values (the visitor id the page sends, and "1" for a
//                                           team's own test lead)
//       human: { kind: 'turnstile' | 'recaptcha-v3' | 'hcaptcha', siteKey: '0x…', env: 'TURNSTILE', field: 'cf-turnstile-response',
//                action: 'contact', minScore: 0.5 },
//                                           opt-in: a human check (forms/human.mjs): a message without a good pass is
//                                           kept as spam; the secret is <env>_SECRET in the environment, the site key
//                                           (public) is what the page shows the widget with; minScore (reCAPTCHA v3
//                                           only, default 0.5) is the lowest score of a person
//     },
//   }
import { AVAILABLE_KINDS, DEFAULT_ACCEPT, DEFAULT_DAY_MB, DEFAULT_FILE_BYTES, DEFAULT_KEEP_DAYS, MAX_FILE_BYTES, PLANNED_KINDS } from './files.mjs';
import { HUMAN_KINDS } from './human.mjs';

const FORM_ID = /^[a-z][a-z0-9-]{0,39}$/;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const TYPES = ['text', 'email', 'tel', 'textarea', 'url', 'file'];
/**
 * The checks a text field may ask for by name (`check`), with the words a visitor reads when the value does not pass. Named
 * on purpose, never a pattern the site writes: a site's own regular expression can take the server minutes on one crafted
 * value (catastrophic backtracking), and no length limit makes every pattern safe. Each of these is one character class
 * repeated, so it takes time in step with the value. `noDigits: true` is a field option of its own.
 */
export const FIELD_CHECKS = Object.freeze({
  letters: { test: /^[\p{L}\p{M}\s]+$/u, words: 'may have only letters and spaces' },
  name: { test: /^[\p{L}\p{M}\s'’.\-]+$/u, words: 'may have only letters, spaces, apostrophes, dots and hyphens' },
  digits: { test: /^[\p{Nd}\s]+$/u, words: 'may have only digits' },
  alphanumeric: { test: /^[\p{L}\p{M}\p{Nd}\s]+$/u, words: 'may have only letters, digits and spaces' },
  code: { test: /^[\p{L}\p{Nd}_-]+$/u, words: 'may have only letters, digits, hyphens and underscores' },
});
export const DIGIT = /\p{Nd}/u;
export const META = ['page', 'referrer', 'landing', 'referringDomain', 'utmSource', 'utmMedium', 'utmCampaign'];
const LIMIT = "You've already submitted a request today. Please try again tomorrow.";
const MAX_FILE_FIELDS = 5;
const ENV_PREFIX = /^[A-Z][A-Z0-9_]{0,30}$/;
// the shape of each human check's public site key
const SITE_KEY = {
  turnstile: /^[0-9A-Za-z_-]{10,100}$/,
  'recaptcha-v3': /^6L[0-9A-Za-z_-]{38}$/,
  hcaptcha: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
};

/** forms.<id>.crm: where its messages go as leads (Odoo only for now). The secrets are named here, never given. */
function crmOf(c, where, has, fields, fail) {
  if (c === undefined || c === null) return null;
  if (typeof c !== 'object' || Array.isArray(c)) fail(`${where}.crm must be an object: { kind: 'odoo', source }.`);
  const known = ['kind', 'env', 'source', 'phone', 'description'];
  for (const k of Object.keys(c)) if (!known.includes(k)) fail(`${where}.crm.${k}: unknown (${known.join(', ')}). The address and sign-in come from the environment.`);
  if (c.kind !== 'odoo') fail(`${where}.crm.kind must be 'odoo'.`);
  const env = c.env ?? 'ODOO';
  if (typeof env !== 'string' || !ENV_PREFIX.test(env)) fail(`${where}.crm.env must be the prefix of the environment variables (capitals, digits and _), e.g. "ODOO" for ODOO_URL.`);
  const source = text(c.source, `${where}.crm.source`, fail, 100);
  const field = (k, dflt) => {
    const v = c[k] === undefined ? dflt : c[k];
    if (v !== null && (typeof v !== 'string' || !has(v))) fail(`${where}.crm.${k}: "${v}" is not one of its fields.`);
    return v;
  };
  return {
    kind: 'odoo',
    env,
    source,
    phone: field('phone', has('phone') ? 'phone' : has('number') ? 'number' : null),
    description: field('description', fields.find((f) => f.type === 'textarea')?.key ?? null),
  };
}

/** forms.<id>.leads: where its real messages go as leads for analytics (Skald only for now). No secret here. */
function leadsOf(c, where, has, fail) {
  if (c === undefined || c === null) return null;
  if (typeof c !== 'object' || Array.isArray(c)) fail(`${where}.leads must be an object: { kind: 'skald', url }.`);
  const known = ['kind', 'url', 'action', 'env', 'vid', 'test'];
  for (const k of Object.keys(c)) if (!known.includes(k)) fail(`${where}.leads.${k}: unknown (${known.join(', ')}). The secret comes from the environment.`);
  if (c.kind !== 'skald') fail(`${where}.leads.kind must be 'skald'.`);
  let url;
  try {
    url = new URL(String(c.url ?? ''));
  } catch {
    fail(`${where}.leads.url must be the lead hook's address.`);
  }
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) fail(`${where}.leads.url must be https (http only on this machine).`);
  if (url.username || url.password || url.search) fail(`${where}.leads.url must be a plain address: the secret comes from the environment.`);
  const action = c.action ?? 'contact';
  if (typeof action !== 'string' || !/^[a-z][a-z0-9_-]{0,19}$/.test(action)) fail(`${where}.leads.action must be a short lowercase word, e.g. "contact".`);
  const env = c.env ?? 'SKALD_LEAD';
  if (typeof env !== 'string' || !ENV_PREFIX.test(env)) fail(`${where}.leads.env must be the prefix of the environment variable (capitals, digits and _), e.g. "SKALD_LEAD" for SKALD_LEAD_SECRET.`);
  const posted = (k) => {
    const v = c[k] ?? null;
    if (v !== null && (typeof v !== 'string' || !KEY.test(v) || has(v))) fail(`${where}.leads.${k} must be the name of a posted value that is not a field.`);
    return v;
  };
  return { kind: 'skald', url: url.href, action, env, vid: posted('vid'), test: posted('test') };
}

/** forms.<id>.human: the human check (Turnstile, reCAPTCHA v3 or hCaptcha). The secret is named here, never given. */
function humanOf(c, where, has, fail) {
  if (c === undefined || c === null) return null;
  const kinds = Object.keys(HUMAN_KINDS);
  const list = kinds.map((k) => `'${k}'`).join(', ');
  if (typeof c !== 'object' || Array.isArray(c)) fail(`${where}.human must be an object: { kind: 'turnstile', siteKey }.`);
  const known = ['kind', 'siteKey', 'env', 'field', 'action', 'minScore'];
  for (const k of Object.keys(c)) if (!known.includes(k)) fail(`${where}.human.${k}: unknown (${known.join(', ')}). The secret comes from the environment.`);
  if (!kinds.includes(c.kind)) fail(`${where}.human.kind must be one of ${list}.`);
  const kind = HUMAN_KINDS[c.kind];
  const env = c.env ?? kind.env;
  const secretWords = `The secret goes only in the server's environment (${env}_SECRET).`;
  if (typeof c.siteKey !== 'string' || !SITE_KEY[c.kind].test(c.siteKey)) fail(`${where}.human.siteKey must be the widget's site key (the public one). If that is the secret key (it looks like the secret key), ${secretWords}`);
  // a Turnstile site key is 24 characters, its secret 35; an hCaptcha site key is a UUID, its secret 0x… or ES_…: a
  // secret pasted here would be published with the site's repo. (A reCAPTCHA site key and secret look alike: the
  // server also refuses a secret that equals the site key.)
  if (c.kind === 'turnstile' && c.siteKey.length > 30) fail(`${where}.human.siteKey looks like the secret key (it is too long for a site key). ${secretWords}`);
  if (typeof env !== 'string' || !ENV_PREFIX.test(env)) fail(`${where}.human.env must be the prefix of the environment variable (capitals, digits and _), e.g. "${kind.env}" for ${kind.env}_SECRET.`);
  const field = c.field ?? kind.field;
  if (typeof field !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(field) || has(field)) fail(`${where}.human.field must be the name of a posted value that is not a field.`);
  // the widget's action, when the page sets one: a pass made for another action is refused (hCaptcha has none)
  const action = c.action ?? null;
  if (action !== null && (c.kind === 'hcaptcha' || typeof action !== 'string' || !/^[A-Za-z0-9_/-]{1,32}$/.test(action))) fail(`${where}.human.action must be the widget's action (letters, digits, _, / and -, at most 32), e.g. "contact"; hCaptcha has none.`);
  // reCAPTCHA v3 scores an action: without one named, a pass made for any other page of the site would be taken
  if (c.kind === 'recaptcha-v3' && action === null) fail(`${where}.human.action is required for 'recaptcha-v3': the name the page gives grecaptcha.execute (letters, digits, _ and /), e.g. "contact".`);
  const out = { kind: c.kind, siteKey: c.siteKey, env, field, action };
  if (c.kind === 'recaptcha-v3') {
    // reCAPTCHA v3 scores a visit from 0 (a bot) to 1 (a person); under minScore it is kept as spam
    const minScore = c.minScore === undefined ? 0.5 : c.minScore;
    if (typeof minScore !== 'number' || !(minScore >= 0 && minScore <= 1)) fail(`${where}.human.minScore must be a number from 0 to 1 (default 0.5).`);
    out.minScore = minScore;
  } else if (c.minScore !== undefined) fail(`${where}.human.minScore: only for 'recaptcha-v3' (the other checks do not score).`);
  return out;
}

const text = (v, what, fail, max = 2000) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`${what} must be text (at most ${max} characters).`);
  return v;
};

/**
 * forms.<id>.variants: one form with several shapes (a footer form, a quote popup, an exit popup), told apart by the value
 * of the posted field `variantBy`. Each variant says which fields it requires (replacing the fields' own `required`) and
 * the shortest length of some (over the field's own `min`).
 */
function variantsOf(f, where, fields, fail) {
  const has = (k) => fields.some((x) => x.key === k);
  const hasText = (k) => fields.some((x) => x.key === k && x.type !== 'file');
  if (f.variants === undefined && f.variantBy === undefined) return { variantBy: null, variants: null };
  if (f.variants === undefined) fail(`${where}.variantBy needs variants: { <value of ${f.variantBy}>: { required: [...], min: {...} } }.`);
  if (typeof f.variantBy !== 'string' || !f.variantBy) fail(`${where}.variants needs variantBy: the name of the field whose value says which variant a post is (e.g. "form_type").`);
  if (!hasText(f.variantBy)) fail(`${where}.variantBy: "${f.variantBy}" is not one of its text fields.`);
  if (!f.variants || typeof f.variants !== 'object' || Array.isArray(f.variants) || !Object.keys(f.variants).length) fail(`${where}.variants must name at least one variant.`);
  const names = Object.keys(f.variants);
  if (names.length > 20) fail(`${where}.variants: at most 20 variants.`);
  const out = {};
  for (const name of names) {
    const v = f.variants[name];
    const at = `${where}.variants.${name}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(name)) fail(`${where}.variants: "${name}" is not a variant name (letters, digits, _ and -, at most 40).`);
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`${at} must be an object: { required: [...], min: {...} }.`);
    for (const k of Object.keys(v)) if (!['required', 'min'].includes(k)) fail(`${at}.${k}: unknown (required, min).`);
    let required = null;
    if (v.required !== undefined) {
      if (!Array.isArray(v.required)) fail(`${at}.required must be a list of field names.`);
      for (const k of v.required) if (typeof k !== 'string' || !has(k)) fail(`${at}.required: "${k}" is not one of its fields.`);
      required = [...new Set(v.required)];
    }
    const min = {};
    for (const [k, n] of Object.entries(v.min ?? {})) {
      const field = fields.find((x) => x.key === k && x.type !== 'file');
      if (!field) fail(`${at}.min.${k}: "${k}" is not one of its text fields.`);
      if (!Number.isInteger(n) || n < 0 || n > field.max) fail(`${at}.min.${k} must be a length from 0 to ${field.max} (the field's max).`);
      min[k] = n;
    }
    out[name] = { required, min };
  }
  return { variantBy: f.variantBy, variants: out };
}

/** A field of type 'file': what kinds it takes (from the bytes, never the name) and how big. */
function fileFieldOf(key, f, where, fail) {
  for (const k of ['min', 'max', 'options']) if (f[k] !== undefined) fail(`${where}.${key}.${k} does not apply to a file field (use accept and maxBytes).`);
  const accept = f.accept ?? DEFAULT_ACCEPT;
  const planned = Array.isArray(accept) ? accept.find((a) => PLANNED_KINDS.includes(a)) : undefined;
  if (planned) fail(`${where}.${key}.accept: “${planned}” is not available yet: archives and old Office files come in a later release. Use ${AVAILABLE_KINDS.join(', ')}.`);
  if (!Array.isArray(accept) || !accept.length || accept.some((a) => !AVAILABLE_KINDS.includes(a))) fail(`${where}.${key}.accept must be a list of the kinds allowed: ${AVAILABLE_KINDS.join(', ')}. Markstage can check only these (never SVG, HTML or programs).`);
  const maxBytes = f.maxBytes ?? DEFAULT_FILE_BYTES;
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_FILE_BYTES) fail(`${where}.${key}.maxBytes must be a size in bytes from 1 to ${MAX_FILE_BYTES} (25 MB).`);
  return { key, label: f.label === undefined ? key : text(f.label, `${where}.${key}.label`, fail, 80), type: 'file', required: f.required === true, min: 0, max: 0, options: null, accept: [...new Set(accept)], maxBytes };
}

function fieldOf(key, f, where, fail) {
  if (!KEY.test(key)) fail(`${where}: "${key}" is not a field name (letters, digits and _).`);
  if (!f || typeof f !== 'object' || Array.isArray(f)) fail(`${where}.${key} must be an object: { label, type, required }.`);
  const type = f.type ?? (key === 'email' ? 'email' : 'text');
  if (!TYPES.includes(type)) fail(`${where}.${key}.type must be one of ${TYPES.join(', ')}.`);
  if (type === 'file') return fileFieldOf(key, f, where, fail);
  for (const k of ['accept', 'maxBytes']) if (f[k] !== undefined) fail(`${where}.${key}.${k} is only for a field of type 'file'.`);
  // a phone number in international form (forms/phone.mjs), and the field its country is kept in
  if (f.format !== undefined && type !== 'tel') fail(`${where}.${key}.format is only for a field of type 'tel'.`);
  if (f.format !== undefined && f.format !== 'e164') fail(`${where}.${key}.format must be 'e164' (the international form, +14165550100).`);
  if (f.countryField !== undefined && f.format !== 'e164') fail(`${where}.${key}.countryField needs format: 'e164' (the country is read against the number's country code).`);
  if (f.countryField !== undefined && (typeof f.countryField !== 'string' || !KEY.test(f.countryField))) fail(`${where}.${key}.countryField must be the name of another field of the form, where the country code is kept.`);
  const max = f.max ?? (type === 'textarea' ? 5000 : 200);
  const min = f.min ?? 0;
  if (!Number.isInteger(max) || max < 1 || max > 20000) fail(`${where}.${key}.max must be a length from 1 to 20000.`);
  if (!Number.isInteger(min) || min < 0 || min > max) fail(`${where}.${key}.min must be a length up to max.`);
  const options = f.options ?? null;
  if (options !== null && (!Array.isArray(options) || options.some((o) => typeof o !== 'string'))) fail(`${where}.${key}.options must be a list of the values allowed.`);
  // a named check (FIELD_CHECKS) and no digits, for a one-line or long text, with the site's own words if it likes
  if (f.pattern !== undefined) fail(`${where}.${key}.pattern: Markstage does not run a pattern of the site's own (one crafted value could hold the server up). Use check: '${Object.keys(FIELD_CHECKS).join("', '")}', or noDigits: true.`);
  if ((f.check !== undefined || f.noDigits !== undefined) && type !== 'text' && type !== 'textarea') fail(`${where}.${key}: check and noDigits are for a field of type 'text' or 'textarea'.`);
  if (f.check !== undefined && !Object.hasOwn(FIELD_CHECKS, f.check)) fail(`${where}.${key}.check must be one of ${Object.keys(FIELD_CHECKS).join(', ')}.`);
  if (f.noDigits !== undefined && typeof f.noDigits !== 'boolean') fail(`${where}.${key}.noDigits must be true or false.`);
  if (f.error !== undefined && f.check === undefined && f.noDigits !== true) fail(`${where}.${key}.error is the words shown when check or noDigits is not met: give one of them.`);
  const error = f.error === undefined ? null : text(f.error, `${where}.${key}.error`, fail, 200);
  return { key, label: f.label === undefined ? key : text(f.label, `${where}.${key}.label`, fail, 80), type, required: f.required === true, min, max, options, format: f.format ?? null, countryField: f.countryField ?? null, check: f.check ?? null, noDigits: f.noDigits === true, error };
}

function formOf(id, f, fail) {
  const where = `forms.${id}`;
  if (!FORM_ID.test(id)) fail(`forms: "${id}" is not a form id (lowercase letters, digits and dashes).`);
  if (!f || typeof f !== 'object' || Array.isArray(f)) fail(`${where} must be an object: { label, fields }.`);
  if (!f.fields || typeof f.fields !== 'object' || !Object.keys(f.fields).length) fail(`${where}.fields must name at least one field.`);
  const fields = Object.entries(f.fields).map(([k, v]) => fieldOf(k, v, `${where}.fields`, fail));
  const has = (k) => fields.some((x) => x.key === k);
  // a text field: the sender's name, email and the like are never a file
  const hasText = (k) => fields.some((x) => x.key === k && x.type !== 'file');
  if (fields.filter((x) => x.type === 'file').length > MAX_FILE_FIELDS) fail(`${where} has more than ${MAX_FILE_FIELDS} file fields: at most ${MAX_FILE_FIELDS} file fields a form.`);
  // a phone's countryField is another text field, and each one is the country of one phone only
  const countries = new Set();
  for (const p of fields.filter((x) => x.countryField)) {
    if (p.countryField === p.key || !hasText(p.countryField)) fail(`${where}.fields.${p.key}.countryField: "${p.countryField}" is not one of its text fields (another one than the phone).`);
    if (countries.has(p.countryField)) fail(`${where}.fields.${p.key}.countryField: "${p.countryField}" is already the country of another phone field.`);
    countries.add(p.countryField);
  }
  const pick = (k, dflt) => {
    if (f[k] === undefined && dflt && has(dflt) && !hasText(dflt)) fail(`${where}.fields.${dflt} is a file: the sender's ${k} must be a text field.`);
    const v = f[k] ?? (hasText(dflt) ? dflt : null);
    if (v !== null && !hasText(v)) fail(`${where}.${k}: "${v}" is not one of its text fields.`);
    return v;
  };
  const meta = {};
  for (const [k, v] of Object.entries(f.meta ?? {})) {
    if (!META.includes(k)) fail(`${where}.meta.${k}: unknown (${META.join(', ')}).`);
    if (typeof v !== 'string' || !KEY.test(v)) fail(`${where}.meta.${k} must be the name of the posted value.`);
    meta[k] = v;
  }
  const num = (k, dflt, lo, hi) => {
    const v = f[k] ?? dflt;
    if (!Number.isInteger(v) || v < lo || v > hi) fail(`${where}.${k} must be a whole number from ${lo} to ${hi}.`);
    return v;
  };
  const extra = (k) => {
    const v = f[k] ?? null;
    if (v !== null && (typeof v !== 'string' || !KEY.test(v) || has(v))) fail(`${where}.${k} must be the name of a posted value that is not a field.`);
    return v;
  };
  const thanks = f.thanks ?? null;
  if (thanks !== null && (typeof thanks !== 'string' || !/^\/[A-Za-z0-9/_.~-]*$/.test(thanks))) fail(`${where}.thanks must be a path on the site, e.g. "/thank-you/".`);
  let reply = null;
  if (f.reply !== undefined && f.reply !== null) {
    if (!pick('email', 'email')) fail(`${where}.reply needs an email field to answer to.`);
    reply = { subject: text(f.reply.subject, `${where}.reply.subject`, fail, 200), text: text(f.reply.text, `${where}.reply.text`, fail, 10000) };
  }
  const label = f.label === undefined ? id : text(f.label, `${where}.label`, fail, 80);
  return {
    id,
    label,
    fields,
    name: pick('name', 'name'),
    email: pick('email', 'email'),
    service: f.service !== undefined ? pick('service', null) : hasText('service') ? 'service' : hasText('service_type') ? 'service_type' : null,
    meta,
    honeypot: extra('honeypot'),
    started: extra('started'),
    minSeconds: num('minSeconds', 3, 0, 600),
    perDay: num('perDay', 3, 1, 1000),
    perHour: num('perHour', 300, 10, 100000),
    limitMessage: f.limitMessage === undefined ? LIMIT : text(f.limitMessage, `${where}.limitMessage`, fail, 300),
    message: f.message === undefined ? 'Thank you. Your message was sent.' : text(f.message, `${where}.message`, fail, 300),
    thanks,
    reply,
    team: { subject: f.team?.subject === undefined ? '{siteName}: a message from {name} ({form})' : text(f.team.subject, `${where}.team.subject`, fail, 200) },
    keepDays: f.keepDays === undefined || f.keepDays === null ? null : num('keepDays', null, 1, 36500),
    ...variantsOf(f, where, fields, fail),
    fileDayMB: f.fileDayMB === undefined ? DEFAULT_DAY_MB : num('fileDayMB', DEFAULT_DAY_MB, 1, 100000),
    fileKeepDays: f.fileKeepDays === undefined ? DEFAULT_KEEP_DAYS : num('fileKeepDays', DEFAULT_KEEP_DAYS, 1, 36500),
    crm: crmOf(f.crm, where, hasText, fields, fail),
    leads: leadsOf(f.leads, where, has, fail),
    human: humanOf(f.human, where, has, fail),
  };
}

/** Check `forms`; `fail(message)` throws the config error. Returns a frozen map id -> form, or null. */
export function formsOf(raw, fail) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('forms must be an object: { <id>: { label, fields } }.');
  const out = {};
  for (const [id, f] of Object.entries(raw)) out[id] = Object.freeze(formOf(id, f, fail));
  return Object.keys(out).length ? Object.freeze(out) : null;
}
