// The site's own words: one entry, src/content/settings/site.json. Markstage cannot edit it yet (its editor opens a JSON
// entry only when the entry has a page), so it is edited as a file; Markstage's own "Site settings" screen is the
// editor's settings, not this file.
// A component never holds a company word: it reads it from here.
import { z } from 'astro:content';

const link = z.object({ label: z.string(), href: z.string() });
// A menu item (Markstage's contract, docs/CONFIG.md "Menus"): `entry` is "<collection>/<id>", a link to that entry that
// the site turns into its address when it builds (src/lib/menu-links.ts); `href` is an address; with neither the item
// is a heading that opens its list. `section` is this template's own: which header item is lit on a page whose address
// does not say (a post belongs to "blog").
const menuItem = link.partial({ href: true }).extend({
  entry: z.string().optional(),
  section: z.string().optional(),
  desc: z.string().optional(),
  children: z.array(z.any()).optional(),
});

export const settings = z.object({
  name: z.string(),
  legalName: z.string().optional(),
  tagline: z.string().default(''),
  /** one line under the logo, e.g. what the company is certified for; empty hides it */
  badge: z.string().default(''),
  /** the booking calendar every call to action ends at, and who the call is with */
  booking: z.object({
    url: z.string().url(),
    minutes: z.number().default(30),
    /** an entry of src/content/authors/: their name, role and picture are shown in the booking dialog */
    host: z.string().optional(),
    /** where "Send a message instead" goes */
    contactPath: z.string().default('/contact/'),
  }),
  /** short proof lines shown beside calls to action, in this order ("Reply within 2 business days") */
  trust: z.array(z.string()).default([]),
  /** what a visitor gets from the call: the booking dialog's list */
  callPoints: z.array(z.string()).default([]),
  /** what the company sells: the contact form's choices and a call to action's `service` */
  services: z.array(z.object({ id: z.string(), label: z.string() })).default([]),
  /** the site-wide call-to-action words; a topic, a page or a post may set its own */
  cta: z.object({
    sticky: z.object({ text: z.string().max(70), button: z.string().max(30) }),
    exit: z.object({ kicker: z.string(), heading: z.string().max(60), lead: z.string().max(160), note: z.string().default('') }),
    closing: z.object({ heading: z.string(), text: z.string(), button: z.string() }),
  }),
  organization: z
    .object({
      email: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
      country: z.string().optional(),
      foundingYear: z.number().optional(),
      sameAs: z.array(z.string().url()).default([]),
    })
    .default({}),
  social: z.array(link).default([]),
});
export type Settings = z.infer<typeof settings>;

/** The site's menus: src/content/navigation/main.json (Markstage's "Site menus" screen edits it). */
export const navigation = z.object({
  primary: z.array(menuItem).default([]),
  footer: z.record(z.array(menuItem)).default({}),
  legal: z.array(menuItem).default([]),
});
