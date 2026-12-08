// The Organization part of Settings → Search & AI (#/settings/search-ai): who the site belongs to, for the structured data
// of every page (docs/HEAD-KIT.md "Organization"): the company's name, logo, contacts, address and profile links, then
// its contact points, offices and what it offers, each with one sentence under it. The server's refusal (a wrong email,
// a year) shows under the field it is about.
import { h, ht } from '../../panel-form';
import type { HeadDoc } from './doc';
import { textField, uid } from './fields';
import type { OrgDraft } from './org-draft';
import { orgLists } from './org-lists';

export { type OrgDraft, orgDraftOf, orgRaw } from './org-draft';

/** The draft's key, the words' key and the setting paths whose refusal shows under the field. */
const ONE_LINE: [keyof OrgDraft & string, string, string[]][] = [
  ['name', 'name', ['organization.name']],
  ['legalName', 'legalName', ['organization.legalName']],
  ['slogan', 'slogan', ['organization.slogan']],
  ['description', 'description', ['organization.description']],
  ['logo', 'logo', ['organization.logo']],
  ['image', 'image', ['organization.image']],
  ['email', 'email', ['organization.email']],
  ['phone', 'phone', ['organization.phone']],
  ['address', 'address', ['organization.address', 'organization.address.streetAddress']],
  ['addressLocality', 'addressLocality', ['organization.address.addressLocality']],
  ['addressRegion', 'addressRegion', ['organization.address.addressRegion']],
  ['postalCode', 'postalCode', ['organization.address.postalCode']],
  ['country', 'country', ['organization.country', 'organization.address.addressCountry']],
  ['addressTelephone', 'addressTelephone', ['organization.address.telephone']],
  ['foundingYear', 'foundingYear', ['organization.foundingYear']],
  ['numberOfEmployees', 'numberOfEmployees', ['organization.numberOfEmployees']],
];
const PLAIN = new Set<string>(['name', 'legalName', 'slogan', 'description', 'address', 'addressLocality', 'addressRegion']);
/** The boxes with one entry per line. */
const LINES: ['founder' | 'areaServed' | 'sameAs', string][] = [
  ['founder', 'organization.founder'],
  ['areaServed', 'organization.areaServed'],
  ['sameAs', 'organization.sameAs'],
];

export function organizationSection(o: { doc: HeadDoc; draft: OrgDraft; edit: boolean; errors: Map<string, string>; changed: () => void; redraw?: () => void }): HTMLElement {
  const { doc, draft, edit, errors, changed } = o;
  const words = doc.organization?.fields ?? {};
  const sec = h('section', 'ms-locks__group');
  sec.dataset.part = 'organization';
  sec.append(h('h3', 'ms-locks__h', 'Organization'), ht('p', 'ms-locks__lead', 'The company behind the site. It goes into the structured data every page carries, which search engines read to know who you are. Fill in only what you want public.'));
  const fields = h('div', 'ms-hk__fields');
  for (const [key, word, paths] of ONE_LINE) {
    const w = words[word] ?? { label: word, hint: '', example: '' };
    const f = textField({
      label: w.label,
      hint: w.hint,
      value: draft[key] as string,
      placeholder: w.example,
      mono: !PLAIN.has(key),
      disabled: !edit,
      message: paths.map((p) => errors.get(p)).filter(Boolean).join(' '),
      onInput: (v) => {
        (draft[key] as string) = v;
        f.setMessage('');
        changed();
      },
    });
    f.input.dataset.organization = key;
    fields.append(f.field);
  }
  for (const [key, path] of LINES) fields.append(linesField(doc, key, path, draft, edit, errors, changed));
  sec.append(fields);
  const lists = h('div', 'ms-hk__lists');
  lists.append(...orgLists({ doc, draft, edit, errors, changed, redraw: o.redraw ?? (() => undefined) }));
  sec.append(lists);
  return sec;
}

/** A box with one entry per line (the founders, the places served, the profile links), with the server's refusal of a line under it. */
function linesField(doc: HeadDoc, key: 'founder' | 'areaServed' | 'sameAs', path: string, draft: OrgDraft, edit: boolean, errors: Map<string, string>, changed: () => void): HTMLElement {
  const w = doc.organization?.fields[key] ?? { label: key, hint: '', example: '' };
  const field = h('div', 'ms-hk__field');
  const id = uid('ms-hk-in');
  const label = ht('label', 'ms-hk__label', w.label);
  label.htmlFor = id;
  const area = Object.assign(h('textarea', `ms-input ms-input--area${key === 'sameAs' ? ' ms-input--code' : ''}`), { id, value: draft[key], placeholder: w.example, rows: 3, disabled: !edit });
  area.spellcheck = false;
  area.dataset.organization = key;
  const hint = ht('p', 'ms-hk__hint', w.hint);
  hint.id = `${id}-hint`;
  const msg = h('p', 'ms-hk__msg');
  msg.id = `${id}-msg`;
  msg.setAttribute('aria-live', 'polite');
  const bad = [...errors].filter(([p]) => p === path || p.startsWith(`${path}.`)).map(([, m]) => m);
  const show = (m: string) => {
    msg.textContent = m;
    area.setAttribute('aria-invalid', String(!!m));
    area.setAttribute('aria-describedby', m ? `${hint.id} ${msg.id}` : hint.id);
  };
  show(bad.join(' '));
  area.addEventListener('input', () => {
    draft[key] = area.value;
    show('');
    changed();
  });
  field.append(label, area, hint, msg);
  return field;
}
