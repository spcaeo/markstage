// A content config that imports its schemas the way Astro (Vite) lets it: no ".ts" on an import, a folder's
// index, a ".js" that is a ".ts" file, and the tsconfig alias "@/". Read by the zod adapter's tests, never built.
import { defineCollection, z } from 'astro:content';
import { menu, node } from './schemas/menu';
import { layout } from './schemas';
import { spacing } from './schemas/spacing.js';
import { tone } from '@/schemas/tone';

const band = z.object({
  heading: z.string(),
  lead: z.string().optional(),
  note: z.string().optional(),
  spacing,
  tone,
  layout,
  hidden: z.boolean().optional(),
  wide: z.boolean().default(false),
});

const pages = defineCollection({
  schema: z.object({
    title: z.string(),
    menu: z.array(menu).default([]),
    tree: node.optional(),
    sections: z.array(z.discriminatedUnion('discriminant', [z.object({ discriminant: z.literal('band'), value: band })])),
  }),
});

export const collections = { pages };
