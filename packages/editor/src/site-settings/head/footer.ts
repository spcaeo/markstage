// Settings → Footer (#/settings/footer): the ready-made parts a site's footer shows (docs/HEAD-KIT.md "Footer parts"):
// "Built with Markstage" and "Read as: Human | Agent (Markdown)". Each is a switch, on until the owner turns it off, with its words under it; on a site with
// more than one locale, the words of each other locale follow (empty: the main words). Owner and administrator; the
// server's GET / PUT head, committed as the person and followed by a build, as Search & AI and Tracking are.
import type { ScreenCtx } from '../../host';
import { h, ht } from '../../panel-form';
import { isStale, issuesOf } from './check';
import { type HeadDoc, type Raw, saveHead } from './doc';
import { type BarState, saveBar, switchRow, textField } from './fields';
import { type FooterDraft, footerDraftOf, footerRaw } from './footer-draft';
import { type Part, mountHeadPart } from './screen';

/** Each part's name and the one sentence of what it is, in the order the screen shows them. */
const PARTS: Record<string, { label: string; short: string; hint: string; component: string }> = {
  builtWith: {
    label: 'Built with Markstage',
    short: 'Credit',
    hint: 'A small credit that says the site is built with Markstage and links to the project page, in a new tab. Turn it off and it leaves every page.',
    component: '<BuiltWith />',
  },
  readAs: {
    label: 'Read as: Human | Agent (Markdown)',
    short: 'Read as',
    hint: 'Lets people and AI agents open the plain-text Markdown copy of the page they are on. On a page with no copy (hidden from search engines, the 404 page) the Markdown choice is plain text that says why.',
    component: '<ReadAs />',
  },
};

function make(doc: HeadDoc, ctx: ScreenCtx, reload: () => Promise<void>): Part {
  const edit = doc.canEdit;
  const meta = doc.footer ?? { fields: {}, defaults: {}, locales: [] };
  const draft: FooterDraft = footerDraftOf(doc);
  const snap = () => JSON.stringify(footerRaw(draft, meta.defaults));
  const base = snap();
  let errors = new Map<string, string>();
  let stale = false;
  let saving = false;
  const dirty = () => snap() !== base;
  const state = (): BarState => ({ dirty: dirty(), saving, stale });
  const bar = saveBar({
    save: 'Save the footer',
    saved: 'Saved.',
    unsaved: 'Not saved yet. Every page shows it once the site is built.',
    onSave: () => void store(),
    onDiscard: () => void reload(),
    onReload: () => void reload(),
  });
  const root = h('div', 'ms-hk');
  const changed = () => bar.render(state());

  /** One word's field; `placeholder` is what shows when it is left empty. */
  const wordField = (path: string, label: string, hint: string, value: string, placeholder: string, set: (v: string) => void) => {
    const f = textField({
      label,
      hint,
      value,
      placeholder,
      disabled: !edit,
      message: errors.get(path) ?? '',
      onInput: (v) => {
        set(v);
        f.setMessage('');
        changed();
      },
    });
    f.input.dataset.footer = path;
    return f.field;
  };

  const partSection = (part: string) => {
    const words = PARTS[part] ?? { label: part, short: part, hint: '', component: '' };
    const p = draft.parts[part]!;
    const sec = h('section', 'ms-locks__group');
    sec.dataset.part = part;
    const rows = h('div', 'ms-locks__rows ms-hk__switches');
    const s = switchRow({ label: words.label, hint: words.hint, checked: p.enabled, disabled: !edit, onChange: (on) => ((p.enabled = on), draw(), changed()) });
    if (p.enabled) {
      const fields = h('div', 'ms-hk__fields');
      for (const [k, f] of Object.entries(meta.fields[part] ?? {})) {
        const def = String(meta.defaults[part]?.[k] ?? '');
        fields.append(wordField(`footer.${part}.${k}`, f.label, `${f.hint} Empty: “${def}”${/[.!?]$/.test(def) ? '' : '.'}`, p.words[k] ?? '', def, (v) => (p.words[k] = v)));
      }
      s.extra.append(fields);
    }
    rows.append(s.row);
    sec.append(rows);
    if (words.component) sec.append(ht('p', 'ms-hk__hint', `It shows where the site’s footer has ${words.component} (a developer adds it once).`));
    return sec;
  };

  /** The words of another locale, part by part: each empty field shows the main words. */
  const localeSection = (code: string, label: string) => {
    const sec = h('section', 'ms-locks__group');
    sec.dataset.locale = code;
    sec.append(h('h3', 'ms-locks__h', `Words in ${label}`), ht('p', 'ms-locks__lead', `The words on the ${label} pages (${code}). Leave a field empty to show the main words there.`));
    const fields = h('div', 'ms-hk__fields');
    for (const [part, partFields] of Object.entries(meta.fields)) {
      if (!draft.parts[part]?.enabled) continue;
      for (const [k, f] of Object.entries(partFields)) {
        const main = draft.parts[part]!.words[k]?.trim() || String(meta.defaults[part]?.[k] ?? '');
        const t = (draft.translations[code]![part] ??= {});
        fields.append(wordField(`footer.translations.${code}.${part}.${k}`, `${PARTS[part]?.short ?? part}: ${f.label[0]!.toLowerCase()}${f.label.slice(1)}`, f.hint, t[k] ?? '', main, (v) => (t[k] = v)));
      }
    }
    if (!fields.childElementCount) fields.append(ht('p', 'ms-hk__empty', 'Every part is off, so there are no words to translate.'));
    sec.append(fields);
    return sec;
  };

  const draw = () => {
    root.replaceChildren(...Object.keys(meta.fields).map(partSection), ...meta.locales.filter((l) => !l.default && draft.translations[l.code]).map((l) => localeSection(l.code, l.label)));
    if (edit) root.append(bar.el);
    bar.render(state());
  };

  const store = async () => {
    if (!dirty() || saving) return;
    saving = true;
    errors = new Map();
    changed();
    const raw: Raw = { ...(doc.settings ?? {}) };
    const footer = footerRaw(draft, meta.defaults);
    if (footer) raw.footer = footer;
    else delete raw.footer;
    try {
      await saveHead(doc, raw, ctx, 'The footer is saved. Every page shows it once the site is built.', () => void reload());
      await reload();
    } catch (err) {
      saving = false;
      if (isStale(err)) stale = true;
      else {
        errors = issuesOf(err);
        ctx.toast(`Not saved: ${(err as Error).message}`, 'error');
      }
      draw();
    }
  };

  draw();
  return { el: root, dirty, update: () => undefined };
}

export function mountFooter(el: HTMLElement, ctx: ScreenCtx): { update(c: ScreenCtx): void } {
  return mountHeadPart(el, ctx, {
    title: 'Footer',
    lead: 'Ready-made parts for the bottom of every page. Each one is on until you turn it off, and its words are yours to change and translate.',
    owns: ['footer'],
    make: (doc, reload) => make(doc, ctx, reload),
  });
}
