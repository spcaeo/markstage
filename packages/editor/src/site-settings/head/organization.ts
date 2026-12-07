// The Organization part of Settings → Search & AI (#/settings/search-ai): who the site belongs to, for the structured data
// of every page (docs/HEAD-KIT.md "Organization"): the company's name, logo, contacts, address and profile links, each
// with one sentence under it. The server's refusal (a wrong email, a year) shows under the field it is about.
import { h, ht } from '../../panel-form';
import type { HeadDoc } from './doc';
import { textField, uid } from './fields';
import type { OrgDraft } from './org-draft';

export { type OrgDraft, orgDraftOf, orgRaw } from './org-draft';

const ONE_LINE: [keyof OrgDraft, string, string][] = [
  ['name', 'name', 'organization.name'],
  ['legalName', 'legalName', 'organization.legalName'],
  ['logo', 'logo', 'organization.logo'],
  ['description', 'description', 'organization.description'],
  ['email', 'email', 'organization.email'],
  ['phone', 'phone', 'organization.phone'],
  ['address', 'address', 'organization.address'],
  ['country', 'country', 'organization.country'],
  ['foundingYear', 'foundingYear', 'organization.foundingYear'],
];
const PLAIN = new Set<keyof OrgDraft>(['name', 'legalName', 'description', 'address']);

export function organizationSection(o: { doc: HeadDoc; draft: OrgDraft; edit: boolean; errors: Map<string, string>; changed: () => void }): HTMLElement {
  const { doc, draft, edit, errors, changed } = o;
  const words = doc.organization?.fields ?? {};
  const sec = h('section', 'ms-locks__group');
  sec.dataset.part = 'organization';
  sec.append(h('h3', 'ms-locks__h', 'Organization'), ht('p', 'ms-locks__lead', 'The company behind the site. It goes into the structured data every page carries, which search engines read to know who you are. Fill in only what you want public.'));
  const fields = h('div', 'ms-hk__fields');
  for (const [key, word, path] of ONE_LINE) {
    const w = words[word] ?? { label: word, hint: '', example: '' };
    const f = textField({
      label: w.label,
      hint: w.hint,
      value: draft[key],
      placeholder: w.example,
      mono: !PLAIN.has(key),
      disabled: !edit,
      message: errors.get(path) ?? '',
      onInput: (v) => {
        draft[key] = v;
        f.setMessage('');
        changed();
      },
    });
    f.input.dataset.organization = key;
    fields.append(f.field);
  }
  fields.append(linksField(doc, draft, edit, errors, changed));
  sec.append(fields);
  return sec;
}

/** The profile links: one address per line, with the server's refusal of a line under the box. */
function linksField(doc: HeadDoc, draft: OrgDraft, edit: boolean, errors: Map<string, string>, changed: () => void): HTMLElement {
  const w = doc.organization?.fields.sameAs ?? { label: 'Profile links', hint: '', example: '' };
  const field = h('div', 'ms-hk__field');
  const id = uid('ms-hk-in');
  const label = ht('label', 'ms-hk__label', w.label);
  label.htmlFor = id;
  const area = Object.assign(h('textarea', 'ms-input ms-input--code ms-input--area'), { id, value: draft.sameAs, placeholder: w.example, rows: 3, disabled: !edit });
  area.spellcheck = false;
  area.dataset.organization = 'sameAs';
  const hint = ht('p', 'ms-hk__hint', w.hint);
  hint.id = `${id}-hint`;
  const msg = h('p', 'ms-hk__msg');
  msg.id = `${id}-msg`;
  msg.setAttribute('aria-live', 'polite');
  const bad = [...errors].filter(([p]) => p === 'organization.sameAs' || p.startsWith('organization.sameAs.')).map(([, m]) => m);
  const show = (m: string) => {
    msg.textContent = m;
    area.setAttribute('aria-invalid', String(!!m));
    area.setAttribute('aria-describedby', m ? `${hint.id} ${msg.id}` : hint.id);
  };
  show(bad.join(' '));
  area.addEventListener('input', () => {
    draft.sameAs = area.value;
    show('');
    changed();
  });
  field.append(label, area, hint, msg);
  return field;
}
