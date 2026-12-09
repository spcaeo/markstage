// The Social part of Settings → Search & AI (#/settings/search-ai): what every page's head and share card takes from the
// site when a page says nothing itself: the site's name, page language, the card shape on X, the site's @handle, the
// default share picture and the site's icons (docs/HEAD-KIT.md "Social"). One hint sentence under each field; the
// server's refusal (a path that does not start with /) shows under the field it is about.
import { h, ht } from '../../panel-form';
import type { HeadDoc } from './doc';
import { textField, uid } from './fields';
import type { SocialDraft } from './social-draft';

export { type SocialDraft, socialDraftOf, socialRaw } from './social-draft';

const CARD_WORDS: Record<string, string> = {
  summary_large_image: 'A big picture above the title (best for most sites)',
  summary: 'A small square picture beside the title',
};

export function socialSection(o: { doc: HeadDoc; draft: SocialDraft; edit: boolean; errors: Map<string, string>; changed: () => void }): HTMLElement {
  const { doc, draft, edit, errors, changed } = o;
  const words = doc.social?.fields ?? {};
  const sec = h('section', 'ms-locks__group');
  sec.dataset.part = 'social';
  sec.append(h('h3', 'ms-locks__h', 'Social'), ht('p', 'ms-locks__lead', 'What a shared link looks like when a page has no card of its own, and the site’s page language and icons. A page’s own title, description and picture (in its settings) always come first.'));
  const fields = h('div', 'ms-hk__fields');
  const add = (key: Exclude<keyof SocialDraft, 'iconUrls'>, word: string, path: string, opts: { mono?: boolean } = {}) => {
    const w = words[word] ?? { label: word, hint: '', example: '' };
    const f = textField({
      label: w.label,
      hint: w.hint,
      value: draft[key],
      placeholder: w.example,
      mono: opts.mono ?? true,
      disabled: !edit,
      message: errors.get(path) ?? '',
      onInput: (v) => {
        draft[key] = v;
        f.setMessage('');
        changed();
      },
    });
    f.input.dataset.social = key;
    fields.append(f.field);
  };
  add('siteName', 'siteName', 'social.siteName', { mono: false });
  add('locale', 'locale', 'social.locale');
  fields.append(cardChoice(doc, draft, edit, changed));
  add('twitterSite', 'twitterSite', 'social.twitterSite');
  add('image', 'image', 'social.image');
  add('imageAlt', 'imageAlt', 'social.imageAlt', { mono: false });
  add('favicon', 'favicon', 'social.icons.favicon');
  add('appleTouchIcon', 'appleTouchIcon', 'social.icons.appleTouchIcon');
  sec.append(fields);
  return sec;
}

/** The shape of the card on X: two choices, each with a plain sentence. */
function cardChoice(doc: HeadDoc, draft: SocialDraft, edit: boolean, changed: () => void): HTMLElement {
  const box = h('fieldset', 'ms-hk__radios');
  box.append(ht('legend', 'ms-hk__label', 'Card shape on X (Twitter)'));
  const name = uid('ms-hk-card');
  for (const value of doc.social?.cards ?? Object.keys(CARD_WORDS)) {
    const l = h('label', 'ms-hk__radio');
    const r = Object.assign(h('input'), { type: 'radio', name, value, checked: draft.twitterCard === value, disabled: !edit });
    r.addEventListener('change', () => {
      if (r.checked) draft.twitterCard = value;
      changed();
    });
    l.append(r, document.createTextNode(CARD_WORDS[value] ?? value));
    box.append(l);
  }
  return box;
}
