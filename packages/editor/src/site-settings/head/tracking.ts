// Settings → Tracking (#/settings/tracking): one field per analytics tool, by its ID only (Markstage writes the loader
// itself, so no pasted code runs), each ID checked as it is typed with the pattern the build uses; when Google Tag
// Manager loads; the Google Ads conversion (its label and the pages it counts on, such as the thank-you page); a note
// that consent banners live inside the tag manager. Owner and administrator; the server's
// GET / PUT head (docs/HEAD-KIT.md), committed as the person and followed by a build.
import type { ScreenCtx } from '../../host';
import { h, ht } from '../../panel-form';
import { type Tracker, isStale, issuesOf, trackerOk } from './check';
import { type HeadDoc, type Raw, saveHead } from './doc';
import { type BarState, saveBar, textField, uid } from './fields';
import { type Part, mountHeadPart } from './screen';

const LOADS: [string, string][] = [
  ['first-interaction', 'On the first click, key or scroll (faster pages)'],
  ['at-once', 'At once'],
];
interface Draft {
  ids: Record<string, string>;
  gtmLoad: string;
  adsLabel: string;
  /** the pages, separated by commas or spaces */
  adsPages: string;
}

// the shapes the server checks (core head.mjs ADS_LABEL, ADS_PAGE), to say what is wrong as it is typed
const ADS_LABEL = /^[A-Za-z0-9_-]{4,40}$/;
const ADS_PAGE = /^\/[^\s?#<>"'\\]{0,300}$/;
const pagesOf = (v: string) => v.split(/[\s,]+/).filter(Boolean);
const labelOk = (v: string) => !v.trim() || ADS_LABEL.test(v.trim());
const pagesOk = (v: string) => pagesOf(v).every((p) => ADS_PAGE.test(p));
const text = (v: unknown) => (typeof v === 'string' ? v : '');

const draftOf = (doc: HeadDoc): Draft => {
  const t = doc.head?.tracking ?? {};
  return {
    ids: Object.fromEntries((doc.trackers ?? []).map((k) => [k.id, text(t[k.id])])),
    gtmLoad: text(t.gtmLoad) || 'first-interaction',
    adsLabel: text(t.adsLabel),
    adsPages: (Array.isArray(t.adsPages) ? t.adsPages : []).join(', '),
  };
};
const wrong = (t: Tracker, v: string) => `“${v.trim()}” is not a ${t.label} ID (such as ${t.example}).`;

function make(doc: HeadDoc, ctx: ScreenCtx, reload: () => Promise<void>): Part {
  const trackers = doc.trackers ?? [];
  const edit = doc.canEdit;
  let draft = draftOf(doc);
  const base = JSON.stringify(draft);
  let stale = false;
  let saving = false;
  const dirty = () => JSON.stringify(draft) !== base;
  const blocked = () => trackers.some((t) => !trackerOk(t, draft.ids[t.id] ?? '')) || !labelOk(draft.adsLabel) || !pagesOk(draft.adsPages);
  const state = (): BarState => ({ dirty: dirty(), blocked: blocked(), saving, stale });

  const bar = saveBar({
    save: 'Save the tracking',
    saved: 'Saved.',
    unsaved: 'Not saved yet. Every page gets the change once it is saved and the site is built.',
    onSave: () => void store(),
    onDiscard: () => void reload(),
    onReload: () => void reload(),
  });

  const root = h('div', 'ms-hk');
  const group = h('section', 'ms-locks__group');
  group.append(h('h3', 'ms-locks__h', 'Tools'), ht('p', 'ms-locks__lead', 'Type the ID of each tool you use. Leave a field empty to keep that tool off.'));
  const fields = h('div', 'ms-hk__fields');
  for (const t of trackers) {
    const f = textField({
      label: t.label,
      hint: t.hint,
      value: draft.ids[t.id] ?? '',
      placeholder: t.example,
      mono: true,
      disabled: !edit,
      onInput: (v) => {
        draft.ids[t.id] = v;
        f.setMessage(trackerOk(t, v) ? '' : wrong(t, v));
        bar.render(state());
      },
    });
    f.input.dataset.tracker = t.id;
    fields.append(f.field);
  }
  group.append(fields);

  const load = h('fieldset', 'ms-hk__radios');
  const hintId = uid('ms-hk-hint');
  load.setAttribute('aria-describedby', hintId);
  load.append(ht('legend', 'ms-hk__label', 'When should Google Tag Manager load?'));
  const name = uid('ms-hk-load');
  for (const [value, text] of LOADS) {
    const l = h('label', 'ms-hk__radio');
    const r = Object.assign(h('input'), { type: 'radio', name, value, checked: draft.gtmLoad === value, disabled: !edit });
    r.addEventListener('change', () => {
      if (r.checked) draft.gtmLoad = value;
      bar.render(state());
    });
    l.append(r, document.createTextNode(text));
    load.append(l);
  }
  const loadHint = ht('p', 'ms-hk__hint', 'Loading it on the first click, key press or scroll keeps pages fast. “At once” also counts visitors who leave without touching the page. It only matters when a Tag Manager ID is set.');
  loadHint.id = hintId;
  load.append(loadHint);
  group.append(load);

  // the Google Ads conversion: which pages count, and for which conversion
  const ads = h('section', 'ms-locks__group');
  ads.dataset.part = 'ads-conversion';
  ads.append(h('h3', 'ms-locks__h', 'Google Ads conversion'), ht('p', 'ms-locks__lead', 'Count a conversion when a visitor reaches one of these pages, such as the thank-you page after a form. It needs the Google Ads ID above. Previews never count.'));
  const adsFields = h('div', 'ms-hk__fields');
  const label = textField({
    label: 'Conversion label',
    hint: 'From Google Ads: Goals → Conversions → your conversion → Tag setup. It is the part after the slash in send_to (AW-123456789/AbC-D_efG-h12).',
    value: draft.adsLabel,
    placeholder: 'AbC-D_efG-h12',
    mono: true,
    disabled: !edit,
    onInput: (v) => {
      draft.adsLabel = v;
      label.setMessage(labelOk(v) ? '' : `“${v.trim()}” is not a conversion label (letters, digits, - and _).`);
      bar.render(state());
    },
  });
  label.input.dataset.tracker = 'adsLabel';
  const pages = textField({
    label: 'Pages it counts on',
    hint: 'The paths of the pages, separated by commas, such as /thank-you/. The same page with or without its last slash counts.',
    value: draft.adsPages,
    placeholder: '/thank-you/',
    mono: true,
    disabled: !edit,
    onInput: (v) => {
      draft.adsPages = v;
      const bad = pagesOf(v).find((p) => !ADS_PAGE.test(p));
      pages.setMessage(bad ? `“${bad}” is not a page of the site: a path that starts with /.` : '');
      bar.render(state());
    },
  });
  pages.input.dataset.tracker = 'adsPages';
  adsFields.append(label.field, pages.field);
  ads.append(adsFields);

  const consent = ht('p', 'ms-locks__note', 'Cookie consent banners belong inside your tag manager. Markstage does not add one.');
  root.append(group, ads, consent);
  if (edit) root.append(bar.el);
  bar.render(state());

  const store = async () => {
    if (!dirty() || blocked() || saving) return;
    saving = true;
    bar.render(state());
    const raw: Raw = { ...(doc.settings ?? {}) };
    const t: Raw = {};
    for (const k of trackers) if (draft.ids[k.id]?.trim()) t[k.id] = draft.ids[k.id]!.trim();
    if (draft.adsLabel.trim()) t.adsLabel = draft.adsLabel.trim();
    if (pagesOf(draft.adsPages).length) t.adsPages = pagesOf(draft.adsPages);
    if (Object.keys(t).length || draft.gtmLoad !== 'first-interaction') t.gtmLoad = draft.gtmLoad;
    if (Object.keys(t).length) raw.tracking = t;
    else delete raw.tracking;
    try {
      await saveHead(doc, raw, ctx, 'The tracking is saved. Every page gets it once the site is built.', () => void reload());
      await reload();
    } catch (err) {
      saving = false;
      if (isStale(err)) stale = true;
      else {
        // the server's refusal, under the field it is about
        for (const [path, message] of issuesOf(err)) {
          const id = /^tracking\.(\w+)/.exec(path)?.[1];
          const input = id ? root.querySelector<HTMLInputElement>(`[data-tracker="${id}"]`) : null;
          input?.setAttribute('aria-invalid', 'true');
          input?.closest('.ms-hk__field')?.querySelector('.ms-hk__msg')?.replaceChildren(message);
        }
        ctx.toast(`Not saved: ${(err as Error).message}`, 'error');
      }
      bar.render(state());
    }
  };

  return { el: root, dirty, update: () => undefined };
}

export function mountTracking(el: HTMLElement, ctx: ScreenCtx): { update(c: ScreenCtx): void } {
  return mountHeadPart(el, ctx, {
    title: 'Tracking',
    lead: 'Add your analytics and tag tools by their ID. Markstage writes the code itself into every page, so nothing is pasted and nothing unknown can run.',
    owns: ['tracking'],
    make: (doc, reload) => make(doc, ctx, reload),
  });
}
