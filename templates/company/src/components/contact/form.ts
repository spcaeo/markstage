// The contact form's behaviour: checks the fields, posts them form-encoded to Markstage's forms route and shows the
// answer in place. Markstage answers JSON: { status: 200, message } once the message is stored, or { status, error }
// (400 a field's problem, 429 the daily limit). A network failure or a page that is not JSON means "say it plainly and
// keep what was typed".
import { CTA_SOURCE_KEY, LANDING_KEY, REFERRER_KEY, readStore } from '../cta/keys';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s().-]{7,20}$/;

type Field = HTMLInputElement | HTMLTextAreaElement;

function setError(input: Field, message: string): boolean {
  const slot = input.closest('.field')?.querySelector<HTMLElement>('.field__err');
  if (slot) slot.textContent = message;
  input.classList.toggle('is-invalid', !!message);
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  return !message;
}

function validate(input: Field): boolean {
  const value = input.value.trim();
  const error = input.dataset.error ?? '';
  if (!value) return setError(input, input.required ? error : '');
  if (input.type === 'email' && !EMAIL.test(value)) return setError(input, error);
  if (input.type === 'tel') {
    const digits = value.replace(/\D/g, '');
    if (!PHONE.test(value) || digits.length < 7 || digits.length > 15) return setError(input, error);
  }
  if (input.tagName === 'TEXTAREA' && value.length < 14) return setError(input, error);
  return setError(input, '');
}

type Answer = { ok: true; message?: string } | { ok: false; message?: string };

async function send(endpoint: string, data: URLSearchParams): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(endpoint, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
  } catch {
    return { ok: false };
  }
  const json = (await res.json().catch(() => ({}))) as { status?: number; message?: string; error?: string };
  if (res.ok && json.status === 200) return { ok: true, message: json.message };
  return { ok: false, message: json.error };
}

export function initContactForm(form: HTMLFormElement): void {
  // with the script on, the site's own messages replace the browser's pop-ups; without it the browser checks the fields
  form.noValidate = true;
  const fields = [...form.querySelectorAll<Field>('input[required], textarea[required], input[type="tel"]')];
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const submitText = submit?.querySelector<HTMLElement>('.cform__submit-text');
  const idleText = submitText?.textContent ?? '';
  const select = form.querySelector<HTMLSelectElement>('[data-service-select]');
  // when the form appeared: Markstage keeps a message sent within 3 seconds of it as spam
  const started = Date.now();

  // ?service=<id> preselects the service (the sticky bar, a service page, the booking dialog's message link)
  const wanted = new URLSearchParams(location.search).get('service') || form.dataset.service;
  if (select && wanted) {
    const match = [...select.options].find((o) => o.dataset.id === wanted);
    if (match) select.value = match.value;
  }

  for (const f of fields) {
    f.addEventListener('blur', () => validate(f));
    f.addEventListener('input', () => f.classList.contains('is-invalid') && validate(f));
  }

  const say = (text: string, kind: 'error' | 'ok') => {
    if (!status) return;
    status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    status.textContent = text;
  };
  const busy = (on: boolean) => {
    form.toggleAttribute('data-busy', on);
    if (submit) submit.disabled = on;
    if (submitText) submitText.textContent = on ? (form.dataset.sending ?? idleText) : idleText;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    say('', 'ok');
    const ok = fields.map(validate).every(Boolean);
    if (!ok) {
      form.querySelector<Field>('.is-invalid')?.focus();
      return;
    }
    const data = new URLSearchParams();
    for (const [key, value] of new FormData(form)) if (typeof value === 'string') data.set(key, value.trim());
    const query = new URLSearchParams(location.search);
    data.set('started', String(started));
    data.set('pageUrl', location.href);
    data.set('referrerURL', readStore('session', REFERRER_KEY));
    data.set('landingURL', readStore('session', LANDING_KEY));
    data.set('u_source', query.get('utm_source') ?? '');
    data.set('u_medium', query.get('utm_medium') ?? '');
    data.set('cta_source', readStore('session', CTA_SOURCE_KEY));

    busy(true);
    const answer = await send(form.action, data);
    busy(false);
    if (answer.ok) {
      form.dataset.state = 'sent';
      say(answer.message || form.dataset.sent || '', 'ok');
      status?.setAttribute('tabindex', '-1');
      status?.focus();
      return;
    }
    // what was typed stays in the fields; Markstage's own words (a field's problem, the daily limit) come first
    say(answer.message ?? form.dataset.failed ?? '', 'error');
  });
}
