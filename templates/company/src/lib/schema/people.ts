// Authors and topics.
import { z } from 'astro:content';
import { cta, seo } from './common';

export const author = z.object({
  name: z.string(),
  role: z.string().optional(),
  bio: z.string().default(''),
  /** a path under src/assets/uploads/ */
  avatar: z.string().optional(),
  /** their own profiles elsewhere: the Person's sameAs in the page's data, linked on their page */
  sameAs: z.array(z.string().url()).default([]),
  /** posts they chose as their best, by slug, shown first on their page */
  featured: z.array(z.string()).default([]),
  seo,
});

/** A topic: a hub page at `path` and the posts whose `topic` is this entry, at <path><slug>/. */
export const topic = z.object({
  title: z.string(),
  path: z.string().regex(/^\/[^\s]*\/$/, 'an address such as /guides/'),
  description: z.string().default(''),
  /** posts shown first on the hub, by slug, in this order; the rest follow, newest first */
  order: z.array(z.string()).default([]),
  /** a short label before the title on the hub ("Start here") */
  kicker: z.string().optional(),
  seo,
  cta,
});
