// The field schema of the pages collection, in the shape Markstage reads (markstage.config.mjs: `schema`). It tells
// the page editor what a page is made of: all 16 kinds of section for "Add section", and a menu of fixed choices
// wherever a field has them (a section's layout and background, a card's icon).
//
// Markstage's field-schema reader takes field objects in the shape a well-known content-editing library makes (its docs,
// API.md "Field schema", say which). The fields below are plain objects of that shape: no package is installed and
// no screen of that library is drawn. This file must say the same as src/lib/schema/sections.ts (what the build accepts); test/editor.test.mjs compares the two, kind
// by kind, field by field and choice by choice, so a change in one that is missing from the other fails the test.
import fs from 'node:fs';

// ---- field makers --------------------------------------------------------------------------------------------------
const validateInteger = () => undefined;
const validateNumber = () => undefined;
const assertRequired = () => undefined;

const text = (label) => ({ kind: 'form', label, defaultValue: () => '', validate: (v) => v });
const integer = (label) => ({ kind: 'form', label, defaultValue: () => null, validate(v) { validateInteger(v); return v; } });
const number = (label) => ({ kind: 'form', label, defaultValue: () => null, validate(v) { validateNumber(v); return v; } });
const relation = (label) => ({ kind: 'form', label, defaultValue: () => null, validate(v) { assertRequired(v); return v; } });
const checkbox = (label, d = false) => ({ kind: 'form', label, defaultValue: () => d });
const select = (label, options, d) => ({ kind: 'form', label, options, defaultValue: () => d });
const ignored = () => ({ kind: 'form', label: 'Ignored', defaultValue: () => ({ value: undefined }) });
/** A value Markstage shows as it is stored and does not edit with a form (the exit popup is `false` or an object). */
const custom = (label) => ({ kind: 'form', label, defaultValue: () => ({ text: '', on: false }) });
const object = (fields, label) => ({ kind: 'object', fields, label });
const array = (element, label) => ({ kind: 'array', element, label });
const conditional = (discriminant, values) => ({ kind: 'conditional', discriminant, values });

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');
/** A choice the build knows by name: each value is a choice, the first is what a new field starts with. */
const pick = (label, values, d = values[0]) => select(label, values.map((value) => ({ label: sentence(value), value })), d);
/**
 * A choice that may be left to the site: "Automatic" is written as "" and the build reads it as not set
 * (src/lib/schema/sections.ts, `optional`). Without it, adding a section would write a layout nobody chose.
 */
const choice = (label, values) => select(label, [{ label: 'Automatic', value: '' }, ...values.map((value) => ({ label: sentence(value), value }))], '');

// ---- what the build accepts (kept in step with src/lib/schema/sections.ts by test/editor.test.mjs) ------------------
const SURFACES = ['plain', 'tint', 'warm', 'geo-grid', 'geo-lines', 'dark'];

/** The icons the site has: one file each in src/icons/. */
const iconNames = () =>
  fs
    .readdirSync(new URL('../src/icons/', import.meta.url))
    .filter((f) => f.endsWith('.svg'))
    .map((f) => f.slice(0, -4))
    .sort();
const icon = () => select('Icon', [{ label: 'None', value: '' }, ...iconNames().map((value) => ({ label: value, value }))], '');

const link = () => object({ text: text('Text'), href: text('Address') }, 'Link');
const button = () =>
  object({ text: text('Text'), href: text('Address'), external: checkbox('Opens in a new tab'), dialog: checkbox('Opens the booking dialog') }, 'Button');
const image = () =>
  object({ src: text('Picture'), alt: text('Alt text'), width: integer('Width'), height: integer('Height'), decorative: checkbox('Decorative (no alt text)') }, 'Picture');
const card = () => object({ icon: icon(), eyebrow: text('Eyebrow'), title: text('Title'), body: text('Text'), link: link() }, 'Item');
const strings = (label) => array(text(label), label);

const KINDS = {
  hero: {
    label: 'Hero',
    fields: {
      variant: choice('Layout', ['split', 'stack']),
      chip: object({ label: text('Label'), action: text('Action'), href: text('Address') }, 'Announcement chip'),
      buttons: array(button(), 'Buttons'),
      trust: checkbox('Show the trust words', true),
      image: image(),
    },
  },
  logos: { label: 'Logos', fields: { variant: choice('Layout', ['row', 'grid']), items: array(object({ name: text('Name'), image: image() }, 'Logo'), 'Logos') } },
  stats: {
    label: 'Stats',
    fields: { variant: choice('Layout', ['strip', 'plain']), items: array(object({ value: text('Value'), label: text('Label') }, 'Figure'), 'Figures') },
  },
  feature: {
    label: 'Feature',
    fields: { variant: choice('Layout', ['image-right', 'image-left']), items: array(card(), 'Rows'), image: image(), buttons: array(button(), 'Buttons') },
  },
  cards: { label: 'Cards', fields: { variant: choice('Layout', ['default', 'lift', 'compact']), items: array(card(), 'Cards'), buttons: array(button(), 'Buttons') } },
  process: {
    label: 'Process',
    fields: {
      variant: choice('Layout', ['across', 'list']),
      items: array(object({ title: text('Title'), body: text('Text'), duration: text('Time') }, 'Step'), 'Steps'),
      buttons: array(button(), 'Buttons'),
    },
  },
  testimonials: {
    label: 'Testimonials',
    fields: {
      variant: choice('Layout', ['featured', 'grid']),
      quotes: array(
        object({ quote: text('Quote'), name: text('Name'), role: text('Role'), company: text('Company'), avatar: text('Picture'), rating: number('Rating (1 to 5)') }, 'Quote'),
        'Quotes',
      ),
    },
  },
  'use-cases': { label: 'Use cases', fields: { variant: choice('Layout', ['tiles', 'compact']), items: array(card(), 'Use cases') } },
  timeline: {
    label: 'Timeline',
    fields: { items: array(object({ title: text('Title'), duration: text('Time'), body: text('Text') }, 'Entry'), 'Entries') },
  },
  prose: { label: 'Text', fields: { html: text('Text'), image: image() } },
  faq: {
    label: 'FAQ',
    fields: { variant: choice('Layout', ['split', 'stack']), faqs: array(object({ q: text('Question'), a: text('Answer') }, 'Question'), 'Questions') },
  },
  'page-list': {
    label: 'Page list',
    fields: { variant: choice('Layout', ['cards', 'list']), source: pick('Shows', ['children', 'topic']), topic: relation('Topic'), limit: integer('Most to show') },
  },
  sources: {
    label: 'Sources',
    fields: { items: array(object({ title: text('Title'), url: text('Address'), note: text('Note') }, 'Source'), 'Sources') },
  },
  contact: { label: 'Contact form', fields: { steps: strings('What happens next'), points: strings('Reassurance lines') } },
  booking: { label: 'Booking', fields: { button: text('Button words'), points: strings('What the call covers') } },
  cta: { label: 'Call to action', fields: { buttons: array(button(), 'Buttons') } },
};

/** What every section has, in the order the build's schema lists it. */
const base = () => ({
  id: text('Anchor (#id)'),
  surface: choice('Background', SURFACES),
  eyebrow: text('Eyebrow'),
  heading: text('Heading'),
  lead: text('Lead'),
});

const sections = array(
  conditional(
    select('Kind', Object.entries(KINDS).map(([value, k]) => ({ label: k.label, value })), 'prose'),
    Object.fromEntries(Object.entries(KINDS).map(([name, k]) => [name, object({ ...base(), ...k.fields }, k.label)])),
  ),
  'Sections',
);

export default {
  collections: {
    pages: {
      label: 'Pages',
      path: 'src/content/pages/*',
      format: { data: 'json' },
      schema: {
        uri: ignored(),
        title: text('Title'),
        published: ignored(),
        modified: ignored(),
        seo: object(
          {
            title: text('Search title'),
            description: text('Search description'),
            canonical: text('Canonical address'),
            robots: strings('Robots'),
            keyphrase: text('Key phrase'),
            ogTitle: text('Social card title'),
            ogDescription: text('Social card description'),
            ogImage: text('Social card picture'),
            breadcrumbTitle: text('Breadcrumb title'),
          },
          'Search engines',
        ),
        cta: object(
          {
            sticky: object({ text: text('Text'), button: text('Button'), service: text('Service'), hidden: checkbox('Hide the bar') }, 'Sticky bar'),
            exit: custom('Exit popup'),
            closing: object({ heading: text('Heading'), text: text('Text'), button: text('Button') }, 'Closing card'),
          },
          'Calls to action',
        ),
        frame: ignored(),
        pageType: ignored(),
        summary: text('Summary'),
        order: number('Order'),
        sections,
        draft: ignored(),
        publishAt: ignored(),
      },
    },
  },
};

// ---- how the reader should treat a text field (the schema's `options` in markstage.config.mjs) ----------------------
/** Text kept as a little HTML: the fields the components draw with `set:html` and bind as rich text. */
const RICH = /\.(lead|body|html|a|quote|note)$/;
/** Text edited in a taller box. */
const MULTILINE = /\.(description|ogDescription|summary)$/;
/** Text that holds an address. */
const URL_FIELDS = /\.(url|canonical|ogImage)$/;

export const options = {
  rich: (_f, path) => RICH.test(path),
  multiline: (_f, path) => MULTILINE.test(path),
  url: (_f, path) => URL_FIELDS.test(path),
  collections: (_f, path) => (path.endsWith('.topic') ? 'topics' : undefined),
};
