// A content config the way an Astro site writes it (read by the zod adapter's tests, never built).
import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';

const button = z.object({ text: z.string(), href: z.string().url(), external: z.boolean().default(false) });

const hero = z.object({
  heading: z.string().describe('The big line at the top'),
  lead: z.string().max(400).optional(),
  tone: z.enum(['light', 'dark']).default('light'),
  size: z.union([z.literal('s'), z.literal('m'), z.literal('l')]).default('m'),
  columns: z.number().int().min(1).max(4).default(2),
  button: button.optional(),
});

const faq = z.object({
  items: z.array(z.object({ q: z.string(), a: z.string().max(2000) })).default([]),
});

const sections = z.array(
  z.discriminatedUnion('discriminant', [
    z.object({ discriminant: z.literal('hero'), value: hero }),
    z.object({ discriminant: z.literal('faq'), value: faq }),
    z.object({ discriminant: z.literal('prose'), value: z.object({ html: z.string() }) }),
  ]),
);

const pages = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/pages' }),
  schema: ({ image }: { image: () => any }) =>
    z.object({
      title: z.string(),
      published: z.iso.date().optional(),
      canonical: z.string().url().optional(),
      cover: image().optional(),
      og: z.object({ src: z.string(), alt: z.string() }).optional(),
      author: reference('authors').optional(),
      related: z.array(reference('pages')).default([]),
      tags: z.record(z.string(), z.string()).optional(),
      sections,
    }),
});

const authors = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/authors' }),
  schema: z.object({ name: z.string() }),
});

export const collections = { pages, authors };
