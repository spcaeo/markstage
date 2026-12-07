// The smaller article parts, finished at build time: heading links, callout cards, key-number tiles, quote names.
// The text is never changed, only marked up.
import { all, addClass, append, closest, hasClass, kids, prepend, text, type El } from './dom';
import { escapeAttr, escapeHtml } from './text';
import { iconSvg } from '../../components/ui/icons';
import { copyButtonHtml } from '../../components/ui/copy-html.mjs';

export interface PartWords {
  /** "Copy link to {heading}" */
  copyLink: (heading: string) => string;
  /** the line under a callout's button, from the site's trust words */
  ctaTrust: string;
}

/** A copy-link button after each h2 and h3 that has an id: the button copies the heading's full address. */
export function headingLinks(root: El, pageUrl: string, words: PartWords) {
  for (const h of all(root).filter((e) => (e.name === 'h2' || e.name === 'h3') && e.attributes.id)) {
    if (closest(h, (p) => p.name === 'summary' || p.name === 'details' || hasClass(p, 'video'))) continue;
    addClass(h, 'has-link');
    const url = `${pageUrl}#${h.attributes.id}`;
    // the site's one copy control (ui/copy-html.mjs): its click and its tick are handled by ui/copy-open.ts
    append(h, copyButtonHtml({ cls: 'h-link', value: url, label: words.copyLink(text(h)), size: 16 }));
  }
}

const CALLOUT_ICONS: [RegExp, string][] = [
  [/call|talk|book|consult|help|expert|ask/i, 'phone-call'],
  [/start|launch|plan|roll|ready|begin/i, 'rocket'],
  [/guide|template|checklist|download|read/i, 'file-text'],
];

/** A callout becomes a card: an icon, the heading and text, and the button, which opens the booking dialog. */
export function callouts(root: El, slug: string, words: PartWords) {
  let n = 0;
  for (const c of all(root).filter((e) => e.name === 'div' && hasClass(e, 'callout'))) {
    const parts = kids(c);
    const heading = parts.find((k) => hasClass(k, 'callout-heading'));
    const action = parts.find((k) => hasClass(k, 'callout-action'));
    const button = action && kids(action).find((k) => k.name === 'a');
    if (!heading || !action || !button || hasClass(c, 'callout--card')) continue;
    n += 1;
    addClass(c, 'callout--card');
    c.attributes['data-reveal'] = '';
    const icon = CALLOUT_ICONS.find(([re]) => re.test(text(c)))?.[1] ?? 'sparkles';
    prepend(c, `<span class="callout__icon" aria-hidden="true">${iconSvg(icon, 20)}</span>`);
    // every call to action opens the booking dialog and names itself, so a lead says which one was clicked
    button.attributes['data-cta'] = '';
    button.attributes['data-cta-source'] = `callout:${slug}:${n}`;
    append(button, `<span class="callout__arrow" aria-hidden="true">${iconSvg('arrow-right', 16)}</span>`);
    if (words.ctaTrust) append(action, `<span class="callout__trust">${escapeHtml(words.ctaTrust)}</span>`);
  }
}

/** A key figure drawn big is a <strong> in its sentence, not a styled span; the tiles reveal as one. */
export function stats(root: El) {
  for (const box of all(root).filter((e) => e.name === 'div' && hasClass(e, 'stats'))) {
    box.attributes['data-reveal'] = '';
    for (const num of all(box).filter((e) => e.name === 'span' && hasClass(e, 'stat__num'))) num.name = 'strong';
  }
}

/** The name under a quote: a last paragraph that starts with a dash is marked as the name. */
export function quoteNames(root: El) {
  for (const q of all(root).filter((e) => e.name === 'blockquote')) {
    const last = kids(q).at(-1);
    if (last?.name === 'p' && /^[—–]\s*\S/.test(text(last))) addClass(last, 'quote-by');
  }
}

/** Links to other sites in the article open safely. */
export function outsideLinks(root: El) {
  for (const a of all(root).filter((e) => e.name === 'a' && /^https?:\/\//i.test(e.attributes.href ?? ''))) {
    a.attributes.rel = 'noopener';
  }
}
