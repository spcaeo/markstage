// Fields that posts and pages share. One schema file per kind of content.
import { z } from 'astro:content';

/** A picture: a path under src/assets/uploads/, its alt text and, once known, its size. */
export const image = z.object({
  src: z.string(),
  alt: z.string().default(''),
  width: z.number().optional(),
  height: z.number().optional(),
  /** true: says nothing its neighbours do not, so alt="" on purpose */
  decorative: z.boolean().optional(),
});

/** What search engines and social cards read. Empty values fall back to the title and the excerpt. */
export const seo = z
  .object({
    title: z.string().optional(),
    description: z.string().optional(),
    canonical: z.string().optional(),
    /** e.g. ['noindex'] keeps a page out of search and out of hreflang */
    robots: z.array(z.string()).optional(),
    keyphrase: z.string().optional(),
    ogTitle: z.string().optional(),
    ogDescription: z.string().optional(),
    ogImage: z.string().optional(),
    breadcrumbTitle: z.string().optional(),
  })
  .default({});

/**
 * A page's or a post's own calls to action. Everything is optional: left out, the topic's words are used, then the
 * site's (src/content/settings/site.json).
 */
export const cta = z
  .object({
    /** the bar that appears at the top after the title has scrolled away */
    sticky: z.object({ text: z.string().max(70).optional(), button: z.string().max(30).optional(), service: z.string().optional(), hidden: z.boolean().optional() }).optional(),
    /** the popup shown once a day when the pointer leaves through the top; false turns it off on this page */
    exit: z.union([z.literal(false), z.object({ heading: z.string().max(60).optional(), lead: z.string().max(160).optional() })]).optional(),
    /** the card after an article */
    closing: z.object({ heading: z.string().optional(), text: z.string().optional(), button: z.string().optional() }).optional(),
  })
  .default({});

/** Markstage's status: a draft, or an entry scheduled for later, is listed in the editor but not built. */
export const status = {
  draft: z.boolean().default(false),
  publishAt: z.coerce.date().optional(),
};

/** The frame a page is drawn in (Markstage's `frames`): full width, a reading column, or one plain column. */
export const frame = z.enum(['full', 'reading', 'plain']).optional();
