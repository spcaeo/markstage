// The contact form's behaviour. The plumbing every Markstage form needs (the time the form appeared, the honeypot, the field
// checks in the site's own words, the post, the answer shown in place with accessible messages) is the shared script
// `@markstage/astro/forms`. What is left here is this site's: the service chosen from the page address, and the
// referrer, landing page and call to action it keeps its own way (the cta scripts store them for the whole visit).
import { initForm } from '@markstage/astro/forms';
import { CTA_SOURCE_KEY, LANDING_KEY, REFERRER_KEY, readStore } from '../cta/keys';

export function initContactForm(form: HTMLFormElement): void {
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const submitText = submit?.querySelector<HTMLElement>('.cform__submit-text');
  const idleText = submitText?.textContent ?? '';
  const select = form.querySelector<HTMLSelectElement>('[data-service-select]');

  // ?service=<id> preselects the service (the sticky bar, a service page, the booking dialog's message link)
  const wanted = new URLSearchParams(location.search).get('service') || form.dataset.service;
  if (select && wanted) {
    const match = [...select.options].find((o) => o.dataset.id === wanted);
    if (match) select.value = match.value;
  }

  initForm(form, {
    // the button's words while sending
    onBusy: (on) => {
      if (submitText) submitText.textContent = on ? (form.dataset.sending ?? idleText) : idleText;
    },
    // this site keeps where the visit began and which call to action was clicked, for the whole visit
    beforeSend: (body) => {
      body.set('referrerURL', readStore('session', REFERRER_KEY));
      body.set('landingURL', readStore('session', LANDING_KEY));
      body.set('cta_source', readStore('session', CTA_SOURCE_KEY));
    },
  });
}
