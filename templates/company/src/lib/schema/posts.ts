// An article: Markdown with these settings above it. The parts inside the body (the FAQ, the sources, a video, key
// numbers) are written in the Markdown itself; the fields here are what sits around it.
import { z } from 'astro:content';
import { cta, frame, image, seo, status } from './common';

export const post = z.object({
  title: z.string(),
  /** the last part of the address; the file name when left out */
  slug: z.string().optional(),
  /** the excerpt: shown on cards and lists, and the default search description */
  description: z.string().default(''),
  date: z.coerce.date(),
  modified: z.coerce.date().optional(),
  /** what changed in the last update: one line shown under the byline */
  updatedNote: z.string().optional(),
  /** a line shown first under the title when the article needs one ("We use this tool ourselves.") */
  disclosure: z.string().optional(),
  /** slugs of posts to offer under "Read next", before the automatic picks */
  readNext: z.array(z.string()).default([]),
  /** an entry of src/content/authors/ */
  author: z.string(),
  /** an entry of src/content/topics/: it decides the address (/<topic path>/<slug>/) and the breadcrumb */
  topic: z.string(),
  tags: z.array(z.string()).default([]),
  cover: image.optional(),
  seo,
  cta,
  frame,
  pageType: z.string().optional(),
  /** "On this page" beside the article, from its h2 headings */
  toc: z.boolean().default(true),
  ...status,
});
export type Post = z.infer<typeof post>;
