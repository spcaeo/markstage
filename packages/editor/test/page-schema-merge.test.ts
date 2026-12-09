// The page's fields when the server has a schema (src/pages/schema.ts): the schema gives the choices and hints, the
// data keeps the kinds it shows (a multi-line or HTML text stays a text area), and a section panel lists only what
// the entry has, plus what the schema fills in or needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldOf, inferField, listedInPanel, mergeGuessed, rootField } from '../src/pages/schema.ts';
import type { Field } from '../src/pages/types.ts';

const select = (values: string[], extra: Partial<Field> = {}) => ({ type: 'select', options: values.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })), ...extra }) as Field;
const band: Field = {
  type: 'object',
  fields: {
    heading: { type: 'text', required: true },
    lead: { type: 'text', optional: true },
    body: { type: 'text', optional: true },
    note: { type: 'text', optional: true },
    spacing: select(['normal', 'wide'], { optional: true, default: 'normal' }),
    link: { type: 'url', optional: true },
    count: { type: 'number', optional: true },
    menu: { type: 'array', optional: true, item: { type: 'object', fields: { label: { type: 'text', required: true }, children: { type: 'custom', recursive: true, optional: true } } } },
  },
} as Field;
const schema: Field = {
  type: 'object',
  fields: {
    title: { type: 'text', required: true },
    sections: {
      type: 'array',
      required: true,
      item: { type: 'conditional', discriminant: select(['band', 'cta']), values: { band, cta: { type: 'object', fields: { label: { type: 'text', required: true } } } }, storage: { discriminant: 'discriminant', value: 'value' } },
    },
  },
} as Field;
const data = {
  title: 'Home',
  sections: [
    {
      discriminant: 'band',
      value: {
        heading: 'Hi',
        lead: 'First line\nSecond line',
        body: '<p>Some <strong>bold</strong> words</p>',
        spacing: 'wide',
        link: 'https://example.com/a-long-address-that-is-more-than-eighty-characters-long/and-more/and-more/',
        count: 3,
        menu: [{ label: 'Top', children: [{ label: 'Sub', children: [{ label: 'Deep' }] }] }],
      },
    },
  ],
};

test('a text the data shows as multi-line or HTML stays a text area; the schema’s own flags and hints stay', () => {
  const root = rootField(schema, data);
  const lead = fieldOf(root, 'sections.0.value.lead', data) as Extract<Field, { type: 'text' }>;
  assert.deepEqual([lead.type, lead.multiline, lead.optional], ['text', true, true]);
  const body = fieldOf(root, 'sections.0.value.body', data) as Extract<Field, { type: 'text' }>;
  assert.deepEqual([body.type, body.rich, body.multiline], ['text', true, true]);
  const heading = fieldOf(root, 'sections.0.value.heading', data) as Extract<Field, { type: 'text' }>;
  assert.deepEqual([!!heading.multiline, heading.required], [false, true]);
});

test('the schema decides everything but the text kind: a choice stays a dropdown with its labels, a link a link, a number a number', () => {
  const root = rootField(schema, data);
  const spacing = fieldOf(root, 'sections.0.value.spacing', data)!;
  assert.deepEqual(spacing, band.type === 'object' ? band.fields.spacing : null);
  assert.equal(fieldOf(root, 'sections.0.value.link', data)!.type, 'url');
  assert.equal(fieldOf(root, 'sections.0.value.count', data)!.type, 'number');
  // a kind with no section on the page is the schema's alone
  const item = (f: Field) => (f.type === 'object' && f.fields.sections.type === 'array' && f.fields.sections.item.type === 'conditional' ? f.fields.sections.item.values.cta : null);
  assert.deepEqual(item(root), item(schema));
});

test('where the schema stopped (a recursive menu) the kinds come from the data', () => {
  const root = rootField(schema, data);
  const children = fieldOf(root, 'sections.0.value.menu.0.children', data)!;
  assert.equal(children.type, 'array');
  assert.equal(fieldOf(root, 'sections.0.value.menu.0.children.0.label', data)!.type, 'text');
  assert.equal(fieldOf(root, 'sections.0.value.menu.0.children.0.children.0.label', data)!.type, 'text');
  // with no data there, it stays as the schema said (shown as stored)
  assert.deepEqual(mergeGuessed({ type: 'custom', recursive: true } as Field, undefined), { type: 'custom', recursive: true });
});

test('no schema: the data alone, as before; a list item that is multi-line makes the field multi-line for all', () => {
  assert.deepEqual(rootField(null, data), inferField(data));
  const list = inferField([{ q: 'a', a: 'short' }, { q: 'b', a: 'one\ntwo' }]) as Extract<Field, { type: 'array' }>;
  const a = (list.item as Extract<Field, { type: 'object' }>).fields.a as Extract<Field, { type: 'text' }>;
  assert.equal(a.multiline, true);
});

test('a section panel lists what the entry has, and what the schema fills in or needs; not an absent optional field', () => {
  const f = (band as Extract<Field, { type: 'object' }>).fields;
  assert.equal(listedInPanel(f.note, undefined), false, 'optional, no default, not in the file');
  assert.equal(listedInPanel(f.note, ''), true, 'in the file');
  assert.equal(listedInPanel(f.spacing, undefined), true, 'the schema has a default: it shows it');
  assert.equal(listedInPanel(f.heading, undefined), true, 'required: to be filled in');
  assert.equal(listedInPanel(inferField('x'), undefined), true, 'a field read from the data has no say');
  assert.equal(listedInPanel({ type: 'checkbox', optional: true } as Field, undefined), false);
  assert.equal(listedInPanel({ type: 'checkbox', optional: true, default: false } as Field, undefined), true);
});
