// One section of a landing page. `kind` says which component draws it (src/components/sections/); each kind has its own
// fields below, and a page that uses a field the kind does not have, or leaves out one it needs, stops the build.
// In the file a section is { "discriminant": "cards", "value": { heading, items, ... } } (Markstage reads its type from
// `discriminant`); src/lib/schema/pages.ts hands it to this schema flat: { kind: 'cards', heading: '...', items: [...] }.
//
// Rich fields (`lead`, `body`, `html`, `a`) hold a little HTML: paragraphs, links, bold. Plain fields hold text.
// An `icon` is a Lucide icon's name; the icon must exist in src/icons/.
import { z } from 'astro:content';
import { image } from './common';

export const SECTION_KINDS = ['hero', 'logos', 'stats', 'feature', 'cards', 'process', 'testimonials', 'use-cases', 'timeline', 'prose', 'faq', 'page-list', 'sources', 'contact', 'booking', 'cta'] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

/** The background of a band. Left out, the page's rhythm of plain, tint and warm bands picks one. */
export const SURFACES = ['plain', 'tint', 'warm', 'geo-grid', 'geo-lines', 'dark'] as const;

/**
 * Markstage's page editor writes "" for a choice left on "Automatic" and an object or list with nothing in it for a
 * group left empty; the build reads all of those as not set. So adding a section never forces a layout or a picture.
 */
const blank = (v: unknown): boolean =>
  v === '' || v == null || v === false || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && Object.values(v as object).every(blank));
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (blank(v) ? undefined : v), schema.optional());

const link = z.object({ text: z.string(), href: z.string() });
/**
 * A button. `dialog: true` makes it a call to action that opens the booking dialog (its `href` is then only the fallback
 * for a browser without JavaScript: use the contact page). A button that points at the site's contact page is one too.
 */
const button = link.extend({ external: z.boolean().optional(), dialog: z.boolean().optional() });
/** A card, a row or a step: an icon, a title, a few words and an optional link. */
const item = z.object({
  icon: optional(z.string()),
  eyebrow: z.string().optional(),
  title: z.string(),
  body: z.string().optional(),
  link: optional(link),
});

/** What every section has: where it can be linked to, its background, and the heading block above its content. */
const base = {
  /** the anchor of this section (#id), for links and the menu; made from the heading when left out */
  id: z.string().optional(),
  surface: optional(z.enum(SURFACES)),
  eyebrow: z.string().optional(),
  heading: z.string().optional(),
  lead: z.string().optional(),
};
// `loose`: Markstage keeps a few markers of its own on a section (a lock, a library link); they pass through.
const kind = <K extends SectionKind, S extends z.ZodRawShape>(k: K, shape: S) => z.object({ kind: z.literal(k), ...base, ...shape }).loose();

export const heroSection = kind('hero', {
  heading: z.string(),
  /** split: the words beside the picture (when there is one); stack: the words, then the picture */
  variant: optional(z.enum(['split', 'stack'])),
  chip: optional(z.object({ label: z.string(), action: z.string(), href: z.string() })),
  buttons: z.array(button).default([]),
  /** show the site's trust words (settings: trust) under the first button */
  trust: z.boolean().default(true),
  image: optional(image),
});

export const logosSection = kind('logos', {
  variant: optional(z.enum(['row', 'grid'])),
  /** a mark is a picture; without one the name is drawn as a wordmark */
  items: z.array(z.object({ name: z.string(), image: optional(image) })).default([]),
});

export const statsSection = kind('stats', {
  variant: optional(z.enum(['strip', 'plain'])),
  /** `value` is written as shown ("830+", "$4M", "4.9"); a whole or decimal number in it counts up when seen */
  items: z.array(z.object({ value: z.string(), label: z.string() })).default([]),
});

export const featureSection = kind('feature', {
  /** which side the picture is on */
  variant: optional(z.enum(['image-right', 'image-left'])),
  items: z.array(item).default([]),
  image: optional(image),
  buttons: z.array(button).default([]),
});

export const cardsSection = kind('cards', {
  variant: optional(z.enum(['default', 'lift', 'compact'])),
  items: z.array(item).default([]),
  buttons: z.array(button).default([]),
});

export const processSection = kind('process', {
  variant: optional(z.enum(['across', 'list'])),
  items: z.array(z.object({ title: z.string(), body: z.string().optional(), duration: z.string().optional() })).default([]),
  buttons: z.array(button).default([]),
});

export const testimonialsSection = kind('testimonials', {
  variant: optional(z.enum(['featured', 'grid'])),
  quotes: z
    .array(
      z.object({
        quote: z.string(),
        name: z.string(),
        role: z.string().optional(),
        company: z.string().optional(),
        /** a path under src/assets/uploads/; the initials are drawn without one */
        avatar: z.string().optional(),
        /** 1 to 5 */
        rating: z.number().min(1).max(5).optional(),
      }),
    )
    .default([]),
});

export const useCasesSection = kind('use-cases', {
  variant: optional(z.enum(['tiles', 'compact'])),
  /** `eyebrow` of an item is who it is for ("Operations leads") */
  items: z.array(item).default([]),
});

export const timelineSection = kind('timeline', {
  items: z.array(z.object({ title: z.string(), duration: z.string().optional(), body: z.string().optional() })).default([]),
});

export const proseSection = kind('prose', {
  /** the text, as a little HTML: paragraphs, h3 and h4 headings, lists, links */
  html: z.string(),
  image: optional(image),
});

export const faqSection = kind('faq', {
  /** split: the heading beside the questions; stack: the heading above them */
  variant: optional(z.enum(['split', 'stack'])),
  faqs: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
});

export const pageListSection = kind('page-list', {
  variant: optional(z.enum(['cards', 'list'])),
  /** children: the pages one level under this page's address; topic: the posts of the topic named in `topic` */
  source: z.enum(['children', 'topic']).default('children'),
  /** an entry of src/content/topics/ (for source: topic) */
  topic: z.string().optional(),
  /** the most cards to show */
  limit: z.number().int().positive().optional(),
});

export const sourcesSection = kind('sources', {
  items: z.array(z.object({ title: z.string(), url: z.string(), note: z.string().optional() })).default([]),
});

export const contactSection = kind('contact', {
  /** what happens after someone sends the form, in order */
  steps: z.array(z.string()).default([]),
  /** short reassurance lines under the form */
  points: z.array(z.string()).default([]),
});

export const bookingSection = kind('booking', {
  button: z.string().optional(),
  /** what the call covers; the site's list (settings: callPoints) when left out */
  points: optional(z.array(z.string())),
});

export const ctaSection = kind('cta', {
  heading: z.string(),
  buttons: z.array(button).default([]),
});

export const section = z.discriminatedUnion('kind', [
  heroSection,
  logosSection,
  statsSection,
  featureSection,
  cardsSection,
  processSection,
  testimonialsSection,
  useCasesSection,
  timelineSection,
  proseSection,
  faqSection,
  pageListSection,
  sourcesSection,
  contactSection,
  bookingSection,
  ctaSection,
]);
export type Section = z.infer<typeof section>;
export type SectionOf<K extends SectionKind> = Extract<Section, { kind: K }>;
export type Button = z.infer<typeof button>;
export type Item = z.infer<typeof item>;
