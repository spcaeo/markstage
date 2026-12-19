// The pages' schema, shared by the content config and the route that draws them (draftOf).
import { z } from 'astro/zod';

const hero = (image: () => z.ZodTypeAny) => z.object({
  heading: z.string(),
  lead: z.string().optional(),
  // words kept as Markdown (paragraphs only, here)
  note: z.string().optional(),
  tone: z.enum(['light', 'dark']).default('light'),
  align: z.enum(['left', 'center']).default('left'),
  picture: z.string().optional(),
  // a file next to the entry, as Astro's own image() reads it
  photo: image().optional(),
  // an SVG file next to the entry, its markup drawn in the page as Astro's SVG components do
  icon: image().optional(),
});
const cards = z.object({ heading: z.string(), variant: z.enum(['grid', 'list']).default('grid'), items: z.array(z.object({ title: z.string() })) });
const counter = z.object({ heading: z.string(), start: z.number().default(0) });

export const page = ({ image }: { image: () => z.ZodTypeAny }) => z.object({
  title: z.string(),
  uri: z.string(),
  updated: z.coerce.date().optional(),
  sections: z.array(
    z.discriminatedUnion('discriminant', [
      z.object({ discriminant: z.literal('hero'), value: hero(image) }),
      z.object({ discriminant: z.literal('cards'), value: cards }),
      z.object({ discriminant: z.literal('counter'), value: counter }),
    ]),
  ),
});
