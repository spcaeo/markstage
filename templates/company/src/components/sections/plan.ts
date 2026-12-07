// What Sections.astro works out before it draws: each section's anchor, its background and its binder, plus the small
// helpers the section components share.
import { sectionBinder, bindSection, type Binder } from '../../lib/markstage/bind';
import type { Section, Button, SURFACES } from '../../lib/schema/sections';
import type { Settings } from '../../lib/schema/settings';
import { idMaker, stripHtml, countOf } from '../ui/text';

export type Surface = (typeof SURFACES)[number];
export type HeadingTag = 'h1' | 'h2' | 'h3' | 'h4';

/** What a section component receives. */
export interface SectionProps<S extends Section = Section> {
  section: S;
  /** the anchor of the section's heading (#id), when it has one */
  id?: string;
  index: number;
  /** Markstage field bindings under sections.<index> (empty outside editor mode) */
  b: Binder;
}

/** The heading levels of a section: its own heading, and the titles of what it holds one level under it. */
export function levels(section: Section, own: HeadingTag = 'h2'): { head: HeadingTag; item: HeadingTag } {
  const head = own;
  // a section without a heading of its own puts its titles at the level the heading would have had
  const item = (section.heading ? (`h${Number(head[1]) + 1}` as HeadingTag) : head);
  return { head, item };
}

/** The bands' backgrounds: the author's choice when there is one, else a turn of plain, tint and warm that never
 *  repeats the band before. A hero and a call-to-action band sit on plain. */
const CYCLE: Surface[] = ['plain', 'tint', 'warm'];
export function planSurfaces(sections: Section[]): Surface[] {
  const out: Surface[] = [];
  let turn = 1;
  sections.forEach((s, i) => {
    const prev = out[i - 1];
    if (s.surface) return out.push(s.surface);
    if (s.kind === 'hero' || s.kind === 'cta') return out.push('plain');
    for (let k = 0; k < CYCLE.length; k++) {
      const c = CYCLE[(turn + k) % CYCLE.length];
      if (c !== prev && c !== (sections[i + 1]?.surface ?? (sections[i + 1]?.kind === 'cta' ? 'plain' : undefined))) {
        turn = (turn + k + 1) % CYCLE.length;
        return out.push(c);
      }
    }
    out.push(CYCLE.find((c) => c !== prev) ?? 'plain');
  });
  return out;
}

/** Anchors for every section with a heading (its own `id`, else made from the heading, unique on the page). */
export function planIds(sections: Section[]): (string | undefined)[] {
  const make = idMaker();
  return sections.map((s) => (s.heading ? make(stripHtml(s.heading), s.id) : s.id));
}

export function planBindings(sections: Section[]) {
  return { binders: sections.map((_, i) => sectionBinder(i)), marks: sections.map((_, i) => bindSection(i)) };
}

/** A button's props: a call to action (opens the booking dialog) when it says so or points at the contact page. */
export function buttonProps(btn: Button, site: Settings) {
  const dialog = btn.dialog ?? btn.href === site.booking.contactPath;
  return { href: btn.href, external: btn.external, dialog, cta: dialog ? 'band' : undefined };
}

/** data-count attributes for a figure: the number inside "830+" or "4.9" counts up when it comes into view. */
export function countAttrs(value: string): { 'data-count'?: string; 'data-decimals'?: string } {
  const n = countOf(value);
  if (!n) return {};
  const decimals = n.split('.')[1]?.length;
  return { 'data-count': n, ...(decimals ? { 'data-decimals': String(decimals) } : {}) };
}
