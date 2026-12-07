// A landing page: a JSON file with its address and a list of sections.
import { z } from 'astro:content';
import { cta, frame, seo, status } from './common';
import { section } from './sections';

// A section is stored as { "discriminant": "hero", "value": { ... } }: Markstage's page editor reads a section's type
// from `discriminant` (its name in the outline, "Add section", the gallery, locks and page-type checks). The
// components get it flat, { kind: 'hero', ... }, so a field in the file is sections.<n>.value.<field>.
const flatten = (v: unknown) =>
  v && typeof v === 'object' && 'discriminant' in v ? { kind: (v as { discriminant: unknown }).discriminant, ...((v as { value?: object }).value ?? {}) } : v;

export const page = z.object({
  /** the whole address, starting and ending with "/" ("/" is the home page) */
  uri: z.string().regex(/^\/([^\s]*\/)?$/, 'an address such as /services/consulting/'),
  title: z.string(),
  published: z.coerce.date().optional(),
  modified: z.coerce.date().optional(),
  seo,
  cta,
  frame,
  pageType: z.string().optional(),
  /** one line for this page's card in a page-list section; the search description when left out */
  summary: z.string().optional(),
  /** the place of this page's card in a page-list section (smallest first, then by title) */
  order: z.number().optional(),
  sections: z.array(z.preprocess(flatten, section)).default([]),
  ...status,
});
export type Page = z.infer<typeof page>;
