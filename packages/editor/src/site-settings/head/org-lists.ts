// The lists of the Organization part: contact points, offices and the offer catalog. Each is a list of rows of text
// fields (Add a row, Remove a row); a row edits its draft and the screen saves it. The server's refusals show under the
// field they are about, found by the setting's path ("organization.contactPoint.1.email"). One hint sentence under each field.
import { ic } from '../../icons';
import { h, iconBtn, ht } from '../../panel-form';
import type { HeadDoc } from './doc';
import { textField, uid } from './fields';
import { blankContact, blankOffer, blankOffice, type OrgDraft } from './org-draft';

type Words = Record<string, { label: string; hint: string; example: string }>;
/** One field of a row: the draft's key, the words' key, the server's key under the row (`err`, default the draft's) and its shape. */
interface Col {
  key: string;
  err?: string;
  mono?: boolean;
  choices?: [string, string][];
}

interface ListOpts<T extends object> {
  title: string;
  lead: string;
  /** the settings path of the list ("organization.contactPoint"), and the words' key of each field is `${wordsKey}.${key}` */
  path: string;
  wordsKey: string;
  rows: T[];
  blank: () => T;
  cols: Col[];
  /** "Contact point", "Office", "Item": the row's name with its number */
  rowName: string;
  add: string;
  empty: string;
  words: Words;
  edit: boolean;
  errors: Map<string, string>;
  changed: () => void;
  redraw: () => void;
}

/** The server's messages for a path and everything under it, as one text. */
const messages = (errors: Map<string, string>, path: string) => [...errors].filter(([p]) => p === path || p.startsWith(`${path}.`)).map(([, m]) => m).join(' ');

function choice(o: { label: string; hint: string; value: string; choices: [string, string][]; disabled: boolean; onInput: (v: string) => void }): HTMLElement {
  const field = h('div', 'ms-hk__field');
  const id = uid('ms-hk-in');
  const label = ht('label', 'ms-hk__label', o.label);
  label.htmlFor = id;
  const select = Object.assign(h('select', 'ms-input'), { id, disabled: o.disabled });
  for (const [value, text] of o.choices) select.append(Object.assign(h('option'), { value, textContent: text }));
  select.value = o.value;
  select.setAttribute('aria-describedby', `${id}-hint`);
  select.addEventListener('change', () => o.onInput(select.value));
  const hint = ht('p', 'ms-hk__hint', o.hint);
  hint.id = `${id}-hint`;
  field.append(label, select, hint);
  return field;
}

function list<T extends object>(o: ListOpts<T>): HTMLElement {
  const sec = h('div', 'ms-hk__list');
  const key = o.path.split('.').pop() ?? '';
  sec.dataset.list = key;
  sec.append(ht('h4', 'ms-hk__subhead', o.title), ht('p', 'ms-hk__hint', o.lead));
  if (!o.rows.length) sec.append(ht('p', 'ms-hk__empty', o.empty));
  o.rows.forEach((row, i) => {
    const at = `${o.path}.${i}`;
    const box = h('fieldset', 'ms-hk__row');
    box.dataset.row = String(i);
    box.append(ht('legend', 'ms-hk__rowname', `${o.rowName} ${i + 1}`));
    const own = [...o.errors].filter(([p]) => p === at).map(([, m]) => m).join(' ');
    if (own) {
      const m = ht('p', 'ms-hk__msg', own);
      m.setAttribute('role', 'alert');
      box.append(m);
    }
    const grid = h('div', 'ms-hk__fields ms-hk__rowfields');
    for (const col of o.cols) {
      const w = o.words[`${o.wordsKey}.${col.key}`] ?? { label: col.key, hint: '', example: '' };
      if (col.choices) {
        grid.append(choice({ label: w.label, hint: w.hint, value: (row as Record<string, string>)[col.key], choices: col.choices, disabled: !o.edit, onInput: (v) => { (row as Record<string, string>)[col.key] = v; o.changed(); } }));
        continue;
      }
      const f = textField({
        label: w.label,
        hint: w.hint,
        value: (row as Record<string, string>)[col.key],
        placeholder: w.example,
        mono: col.mono ?? false,
        disabled: !o.edit,
        message: messages(o.errors, `${at}.${col.err ?? col.key}`),
        onInput: (v) => {
          (row as Record<string, string>)[col.key] = v;
          f.setMessage('');
          o.changed();
        },
      });
      f.input.dataset.field = `${key}.${col.key}`;
      grid.append(f.field);
    }
    box.append(grid);
    if (o.edit)
      box.append(
        iconBtn('trash', `Remove ${o.rowName.toLowerCase()} ${i + 1}`, () => {
          o.rows.splice(i, 1);
          o.redraw();
          o.changed();
        }),
      );
    sec.append(box);
  });
  if (o.edit) {
    const add = Object.assign(h('button', 'ms-btn ms-btn--sm', `${ic('plus', 14)}<span>${o.add}</span>`), { type: 'button' });
    add.addEventListener('click', () => {
      o.rows.push(o.blank());
      o.redraw();
      const rows = document.querySelectorAll<HTMLElement>(`.ms-hk__list[data-list="${key}"] .ms-hk__row`);
      rows[rows.length - 1]?.querySelector<HTMLElement>('input, select')?.focus();
      o.changed();
    });
    sec.append(add);
  }
  return sec;
}

/** The three lists: contact points, offices, and what the company offers (a name for the catalog, then its items). */
export function orgLists(o: { doc: HeadDoc; draft: OrgDraft; edit: boolean; errors: Map<string, string>; changed: () => void; redraw: () => void }): HTMLElement[] {
  const { doc, draft, edit, errors, changed, redraw } = o;
  const words = doc.organization?.fields ?? {};
  const common = { words, edit, errors, changed, redraw };
  const contacts = list({
    ...common,
    title: words.contactPoint?.label ?? 'Contact points',
    lead: words.contactPoint?.hint ?? '',
    path: 'organization.contactPoint',
    wordsKey: 'contactPoint',
    rows: draft.contactPoint,
    blank: blankContact,
    rowName: 'Contact point',
    add: 'Add a contact point',
    empty: 'None yet. The email and phone above make one support contact.',
    cols: [{ key: 'contactType' }, { key: 'telephone', mono: true }, { key: 'email', mono: true }, { key: 'url', mono: true }, { key: 'areaServed' }, { key: 'availableLanguage' }],
  });
  const offices = list({
    ...common,
    title: words.location?.label ?? 'Offices',
    lead: words.location?.hint ?? '',
    path: 'organization.location',
    wordsKey: 'location',
    rows: draft.location,
    blank: blankOffice,
    rowName: 'Office',
    add: 'Add an office',
    empty: 'No offices yet.',
    cols: [{ key: 'name' }, { key: 'streetAddress', err: 'address.streetAddress' }, { key: 'addressLocality', err: 'address.addressLocality' }, { key: 'addressRegion', err: 'address.addressRegion' }, { key: 'postalCode', err: 'address.postalCode' }, { key: 'addressCountry', err: 'address.addressCountry', mono: true }, { key: 'telephone', mono: true }],
  });
  const catalog = h('div', 'ms-hk__list');
  catalog.dataset.list = 'hasOfferCatalog';
  const nameWords = words['hasOfferCatalog.name'] ?? { label: 'Catalog name', hint: '', example: '' };
  const name = textField({ label: nameWords.label, hint: nameWords.hint, value: draft.catalogName, placeholder: nameWords.example, disabled: !edit, message: messages(errors, 'organization.hasOfferCatalog.name'), onInput: (v) => { draft.catalogName = v; name.setMessage(''); changed(); } });
  name.input.dataset.field = 'hasOfferCatalog.name';
  const items = list({
    ...common,
    title: words.hasOfferCatalog?.label ?? 'What you offer',
    lead: words.hasOfferCatalog?.hint ?? '',
    path: 'organization.hasOfferCatalog.items',
    wordsKey: 'hasOfferCatalog.items',
    rows: draft.catalogItems,
    blank: blankOffer,
    rowName: 'Item',
    add: 'Add a service or product',
    empty: 'Nothing listed yet.',
    cols: [{ key: 'name' }, { key: 'description' }, { key: 'url', mono: true }, { key: 'type', choices: [['', 'Service'], ['Product', 'Product']] }, { key: 'price', mono: true }, { key: 'priceCurrency', mono: true }],
  });
  // the name of the catalog sits under the list's heading
  items.children[1]?.after(name.field);
  catalog.append(items);
  return [contacts, offices, catalog];
}
