// A small browser script for Markstage forms (docs/API-INBOX.md "The browser script"). A site's form posts to its own
// host, `/markstage/forms/<id>`; this script does the plumbing every site would otherwise write:
//   - fills what the server's spam checks and the Inbox read: the time the form appeared (`started`), where the visitor
//     came from, the first page they landed on and the UTM tags, and keeps a honeypot field out of reach of people;
//   - checks the fields the browser can (required, email, phone, minlength) and says so in the site's own words
//     (`data-error` on the field), before anything is sent;
//   - posts the form (multipart when a file is chosen, form-encoded otherwise), and shows the server's answer in place:
//     a field's problem next to the field (aria-invalid and aria-describedby), the rest in a live region; the whole
//     answer is plain words, from the form's own settings on the server (its `message`, its daily limit's words);
//   - goes on to the thank-you page (`data-ms-thanks`) after a stored message, or shows the message and clears the form.
// No framework, no dependency. A form still works without the script: it is an ordinary post, and the server answers
// a page navigation with a redirect to the thank-you page.
//
//   <form method="post" action="/markstage/forms/contact" data-markstage-form data-ms-thanks="/thank-you/">…</form>
//   import { initForms } from '@markstage/astro/forms';
//   initForms();
//
// Hooks for what only the site knows: `beforeSend(body, form)` (add a bot-check token, a phone picker's international
// number and country, an extra value, or replace a visit value the site keeps its own way), `onBusy(on, form)` (change the
// button's words while sending) and `names` (the posted names when a form's `meta` uses others). A reCAPTCHA v3 or
// Turnstile token is added the same way: `beforeSend(body) { body.set('g-recaptcha-response', await grecaptcha.execute(key, { action: 'contact' })) }`.
// A flag-and-country phone picker (intl-tel-input and the like) is plugged in there too: `body.set('phone', iti.getNumber());
// body.set('country_code', iti.getSelectedCountryData().iso2.toUpperCase())`, for a form whose phone field has `format: 'e164'`
// and `countryField: 'country_code'` (docs/CONFIG.md "Forms").

/** The posted names the server's forms are configured with by default (docs/CONFIG.md "Forms": meta, started, honeypot). */
export const NAMES = {
  started: 'started',
  page: 'pageUrl',
  referrer: 'referrerURL',
  landing: 'landingURL',
  referringDomain: 'referrerDomain',
  utmSource: 'u_source',
  utmMedium: 'u_medium',
  utmCampaign: 'u_campaign',
  honeypot: 'hp_website',
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s().-]{7,20}$/;
const WORDS = {
  required: 'Please fill in this field.',
  email: 'Please enter an email address.',
  tel: 'Please enter a phone number.',
  short: 'This is too short.',
  failed: 'The message could not be sent. Please check your connection and try again.',
  sending: 'Sending…',
};
const LANDING_KEY = 'markstage.landing';
const REFERRER_KEY = 'markstage.referrer';

/**
 * Where the visitor is and came from: {page, referrer, landing, referringDomain, utmSource, utmMedium, utmCampaign}.
 * The referrer and the landing page are kept for the visit (`store`: sessionStorage), so a form on the third page
 * still says which page the visit began on and who sent it. A referrer from the site itself is not "where they came from".
 */
/** An address with only its utm_* parameters left: no other query (a token, an email address), no #part and no sign-in is passed on. */
function plainAddress(address) {
  try {
    const u = new URL(address);
    const keep = new URLSearchParams();
    for (const [k, v] of u.searchParams) if (/^utm_[a-z_]+$/.test(k)) keep.append(k, v);
    u.search = keep.toString();
    u.hash = '';
    u.username = '';
    u.password = '';
    return u.href;
  } catch {
    return '';
  }
}

export function visitContext({ href, referrer = '', store = null } = {}) {
  const url = new URL(href);
  const read = (k) => {
    try {
      return store?.getItem(k) ?? '';
    } catch {
      return '';
    }
  };
  const write = (k, v) => {
    try {
      store?.setItem(k, v);
    } catch {
      // storage off (private mode): the visit's first page is then just this one
    }
  };
  let outside = '';
  try {
    outside = referrer && new URL(referrer).host !== url.host ? referrer : '';
  } catch {
    outside = '';
  }
  if (!read(LANDING_KEY)) {
    write(LANDING_KEY, plainAddress(url.href));
    write(REFERRER_KEY, plainAddress(outside));
  }
  const ref = plainAddress(read(REFERRER_KEY) || outside);
  let domain = '';
  try {
    domain = ref ? new URL(ref).hostname.replace(/^www\./, '') : '';
  } catch {
    domain = '';
  }
  const q = url.searchParams;
  return { page: plainAddress(url.href), referrer: ref, landing: plainAddress(read(LANDING_KEY) || url.href), referringDomain: domain, utmSource: q.get('utm_source') ?? '', utmMedium: q.get('utm_medium') ?? '', utmCampaign: q.get('utm_campaign') ?? '' };
}

/**
 * What the server answered, in words and fields: {ok, message, fields}. `json` is the parsed answer or null (a page that is
 * not JSON, a gateway's error). 200 with a message is a stored message; anything else is a problem, with the server's own
 * words when it gave any.
 */
export function answerOf(status, json) {
  const body = json && typeof json === 'object' ? json : {};
  if (status >= 200 && status < 300 && body.status === 200) return { ok: true, message: typeof body.message === 'string' ? body.message : '', fields: {} };
  const fields = body.fields && typeof body.fields === 'object' ? Object.fromEntries(Object.entries(body.fields).filter(([, v]) => typeof v === 'string')) : {};
  return { ok: false, message: typeof body.error === 'string' ? body.error : '', fields };
}

/** One field's problem before sending, or '' (required, email, phone, minlength), in the site's words (`data-error`) first. */
export function problemOf({ value, type = 'text', required = false, minLength = 0, error = '' }, words = WORDS) {
  const v = String(value ?? '').trim();
  const say = (fallback) => error || fallback;
  if (!v) return required ? say(words.required) : '';
  // (a length first: the pattern can try many ways to split a long address with many dots)
  if (type === 'email' && (v.length > 254 || !EMAIL.test(v))) return say(words.email);
  if (type === 'tel') {
    const digits = v.replace(/\D/g, '').length;
    if (!PHONE.test(v) || digits < 7 || digits > 15) return say(words.tel);
  }
  if (minLength > 0 && v.length < minLength) return say(words.short);
  return '';
}

const uid = (() => {
  let n = 0;
  return () => `ms-form-${++n}`;
})();

/**
 * The form's own built-in properties and methods, taken from the prototypes: a form lets its fields shadow them (a field
 * named `action`, `reset`, `elements`, `querySelector` or `ownerDocument` replaces form.action, form.reset() and so on).
 */
function builtins(form) {
  const E = Element.prototype;
  const own = (proto, key) => Object.getOwnPropertyDescriptor(proto, key).get.call(form);
  return {
    attr: (k) => E.getAttribute.call(form, k),
    setAttr: (k, v) => E.setAttribute.call(form, k, v),
    toggle: (k, on) => E.toggleAttribute.call(form, k, on),
    q: (sel) => E.querySelector.call(form, sel),
    qa: (sel) => [...E.querySelectorAll.call(form, sel)],
    append: (node) => E.append.call(form, node),
    on: (type, fn, opts) => EventTarget.prototype.addEventListener.call(form, type, fn, opts),
    off: (type, fn) => EventTarget.prototype.removeEventListener.call(form, type, fn),
    elements: () => own(HTMLFormElement.prototype, 'elements'),
    doc: () => own(Node.prototype, 'ownerDocument'),
    reset: () => HTMLFormElement.prototype.reset.call(form),
    data: (k) => E.getAttribute.call(form, `data-ms-${k}`),
  };
}

/**
 * Wire one form. Returns {destroy}. `options`: names (posted names), words (messages), thanks (a path), beforeSend, honeypot
 * (make the hidden field when the markup has none, default true), fetch, store.
 */
export function initForm(form, options = {}) {
  const names = { ...NAMES, ...options.names };
  const words = { ...WORDS, ...options.words };
  const doFetch = options.fetch ?? ((...a) => fetch(...a));
  const store = options.store ?? (typeof sessionStorage === 'undefined' ? null : sessionStorage);
  const f = builtins(form);
  const doc = f.doc();
  f.setAttr('novalidate', '');

  // when the form appeared: the server keeps a message sent within seconds of it as spam
  const created = Date.now();
  let appeared = null;
  const seen = () => {
    appeared ??= Date.now();
  };
  let observer = null;
  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen();
        observer.disconnect();
      }
    });
    observer.observe(form);
  } else seen();
  f.on('focusin', seen, { once: true });

  // the honeypot: a field people never reach (not for a screen reader, not by keyboard, not remembered by the browser)
  let trap = f.elements().namedItem(names.honeypot);
  if (!trap && options.honeypot !== false) {
    const wrap = doc.createElement('div');
    wrap.hidden = true;
    wrap.setAttribute('aria-hidden', 'true');
    trap = Object.assign(doc.createElement('input'), { type: 'text', name: names.honeypot, tabIndex: -1, autocomplete: 'off', value: '' });
    wrap.append(trap);
    f.append(wrap);
  } else if (trap) {
    trap.tabIndex = -1;
    trap.setAttribute('autocomplete', 'off');
    trap.closest('div,p,label,span')?.setAttribute('aria-hidden', 'true');
  }

  const status = f.q('[data-ms-status]') ?? (() => {
    const p = doc.createElement('p');
    p.setAttribute('data-ms-status', '');
    p.setAttribute('role', 'status');
    p.setAttribute('aria-live', 'polite');
    f.append(p);
    return p;
  })();
  const submit = f.q('[type="submit"]');
  const idle = submit?.textContent ?? '';

  const say = (text, kind) => {
    status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    status.textContent = text;
    f.setAttr('data-state', kind === 'error' ? 'error' : text ? 'sent' : '');
  };
  const slotOf = (input) => {
    const name = input.getAttribute('name') ?? '';
    let slot = f.qa('[data-ms-error]').find((e) => e.getAttribute('data-ms-error') === name);
    if (!slot) {
      slot = doc.createElement('span');
      slot.setAttribute('data-ms-error', name);
      slot.id = uid();
      input.after(slot);
    }
    if (!slot.id) slot.id = uid();
    return slot;
  };
  const mark = (input, message) => {
    const slot = slotOf(input);
    slot.textContent = message;
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    // the error is read with the field; the field's other descriptions stay
    const ids = new Set((input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
    if (message) ids.add(slot.id);
    else ids.delete(slot.id);
    if (ids.size) input.setAttribute('aria-describedby', [...ids].join(' '));
    else input.removeAttribute('aria-describedby');
    return !message;
  };
  const check = (input) => mark(input, problemOf({ value: input.value, type: input.type, required: input.required, minLength: input.minLength > 0 ? input.minLength : 0, error: input.dataset.error ?? '' }, words));
  const inputs = () => [...f.elements()].filter((e) => e.name && e.name !== names.honeypot && !['hidden', 'submit', 'button', 'file', 'checkbox', 'radio'].includes(e.type) && !e.disabled);

  // fields are checked when the form is sent, and again as the visitor types once one is marked: not when they leave a field
  // (a message appearing under it then would move the Send button they are about to press, and the press would miss)
  const onInput = (e) => e.target.getAttribute?.('aria-invalid') === 'true' && check(e.target);
  f.on('input', onInput);

  const busy = (on) => {
    f.toggle('data-busy', on);
    f.setAttr('aria-busy', String(on));
    if (submit) {
      submit.disabled = on;
      if (!options.onBusy && submit.children.length === 0) submit.textContent = on ? (f.data('sending') ?? words.sending) : idle;
    }
    options.onBusy?.(on, form);
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    say('', 'ok');
    const bad = inputs().filter((i) => !check(i));
    if (bad.length) {
      bad[0].focus();
      return;
    }
    const data = new FormData(form);
    const files = [...data.values()].some((v) => typeof File !== 'undefined' && v instanceof File && v.size > 0);
    let body = data;
    if (!files) {
      body = new URLSearchParams();
      // (append: a name sent more than once, checkboxes and multiple selects, stays as many values)
      for (const [k, v] of data) if (typeof v === 'string') body.append(k, v.trim());
    } else for (const [k, v] of [...data]) if (typeof File !== 'undefined' && v instanceof File && !v.size && !v.name) data.delete(k);
    const ctx = visitContext({ href: doc.location.href, referrer: doc.referrer, store });
    body.set(names.started, String(appeared ?? created));
    for (const [key, name] of [['page', names.page], ['referrer', names.referrer], ['landing', names.landing], ['referringDomain', names.referringDomain], ['utmSource', names.utmSource], ['utmMedium', names.utmMedium], ['utmCampaign', names.utmCampaign]]) {
      // a form that has no such field in its markup leaves it for the server to drop (only the form's own meta is kept)
      body.set(name, ctx[key]);
    }
    busy(true);
    let res = null;
    let json = null;
    try {
      await options.beforeSend?.(body, form);
      res = await doFetch(new URL(f.attr('action') ?? '', doc.baseURI).href, { method: 'POST', body, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      json = await res.json().catch(() => null);
    } catch {
      res = null;
    }
    busy(false);
    if (!res) return say(f.data('failed') ?? words.failed, 'error');
    const answer = answerOf(res.status, json);
    if (answer.ok) {
      const thanks = options.thanks ?? f.data('thanks');
      if (thanks) return void doc.location.assign(thanks);
      f.reset();
      for (const i of inputs()) mark(i, '');
      say(answer.message || f.data('sent') || '', 'ok');
      status.setAttribute('tabindex', '-1');
      status.focus();
      return;
    }
    // a field's problem sits by the field; what is left (the daily limit, a bot check, a busy server) is the summary
    let first = null;
    for (const [name, message] of Object.entries(answer.fields)) {
      const input = f.elements().namedItem(name);
      if (input && 'setAttribute' in input) {
        mark(input, message);
        first ??= input;
      }
    }
    if (first) {
      say(answer.message && !Object.values(answer.fields).includes(answer.message) ? answer.message : '', 'error');
      first.focus();
    } else say(answer.message || f.data('failed') || words.failed, 'error');
  };
  f.on('submit', onSubmit);

  return {
    destroy() {
      observer?.disconnect();
      f.off('submit', onSubmit);
      f.off('input', onInput);
    },
  };
}

/** Wire every form on the page that carries `data-markstage-form` (or posts to /…/forms/<id>). Returns the handles. */
export function initForms(options = {}, root = typeof document === 'undefined' ? null : document) {
  if (!root) return [];
  const forms = [...root.querySelectorAll('form')].filter((f) => f.hasAttribute('data-markstage-form') || /\/forms\/[a-z][a-z0-9-]*\/?$/.test(f.getAttribute('action') ?? ''));
  return forms.map((f) => initForm(f, options));
}
