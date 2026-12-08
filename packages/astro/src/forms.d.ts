/** The posted names a form is configured with (docs/CONFIG.md "Forms"). */
export interface FormNames {
  started: string;
  page: string;
  referrer: string;
  landing: string;
  referringDomain: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  honeypot: string;
}
export const NAMES: FormNames;

export interface VisitContext { page: string; referrer: string; landing: string; referringDomain: string; utmSource: string; utmMedium: string; utmCampaign: string }
/** Where the visitor is and came from; the first page and its referrer are kept for the visit. */
export function visitContext(input: { href: string; referrer?: string; store?: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null }): VisitContext;

export interface Answer { ok: boolean; message: string; fields: Record<string, string> }
/** What the server's answer means: stored, or a problem with the server's own words and the fields' problems. */
export function answerOf(status: number, json: unknown): Answer;

export interface Words { required: string; email: string; tel: string; short: string; failed: string; sending: string }
/** One field's problem before sending, or an empty string. */
export function problemOf(field: { value: string; type?: string; required?: boolean; minLength?: number; error?: string }, words?: Words): string;

export interface FormOptions {
  /** the posted names, when the form's `meta`, `started` and `honeypot` use others */
  names?: Partial<FormNames>;
  /** the script's own messages (the site's `data-error` on a field comes first) */
  words?: Partial<Words>;
  /** go here after a stored message (also `data-ms-thanks` on the form); else the message is shown and the form cleared */
  thanks?: string;
  /** add what only the site knows to the body just before it is sent: a bot-check token, a phone picker's number and country */
  beforeSend?: (body: FormData | URLSearchParams, form: HTMLFormElement) => void | Promise<void>;
  /** called when sending starts and ends: change the button's words (the default does it when the button holds only text) */
  onBusy?: (on: boolean, form: HTMLFormElement) => void;
  /** make the hidden honeypot field when the markup has none (default true) */
  honeypot?: boolean;
  fetch?: typeof fetch;
  store?: Storage | null;
}
export function initForm(form: HTMLFormElement, options?: FormOptions): { destroy(): void };
/** Wire every form with `data-markstage-form`, or whose action is /…/forms/<id>. */
export function initForms(options?: FormOptions, root?: Document | null): { destroy(): void }[];
