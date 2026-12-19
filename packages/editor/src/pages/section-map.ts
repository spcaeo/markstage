// Which section of the entry a section of the page is (draft-view.ts). The page numbers its sections as it was drawn;
// the entry's numbers move on with every section put in, moved or taken out. Both started from the same saved list, so
// the changes that made each of them, in order, say which section is the same one.
import type { Change } from './types';

const IN_SECTION = /^sections\.(\d+)(?=\.|$)/;

/** The changes that put a section in, move it or take it out: their paths name other sections before and after. */
export const reshapes = (ch: Change): boolean => (ch.op === 'remove' ? /^sections\.\d+$/.test(ch.path) : ch.path === 'sections');

/** A name for each section of a list of `count` after `ops`; those put in by the `n`th change are named by it. */
function names(count: number, ops: Change[], side: (n: number) => string): string[] {
  let out = Array.from({ length: count }, (_, i) => String(i));
  ops.forEach((ch, n) => {
    const name = `${side(n)}${n}`;
    const at = (i: number) => Math.max(0, Math.min(i, out.length));
    if (ch.op === 'remove') out.splice(Number(ch.path.slice('sections.'.length)), 1);
    else if (ch.op === 'insert') out.splice(at(ch.index), 0, name);
    else if (ch.op === 'duplicate') out.splice(ch.index + 1, 0, name);
    else if (ch.op === 'move') {
      const [one] = out.splice(ch.from, 1);
      if (one !== undefined) out.splice(ch.to, 0, one);
    } else out = Array.isArray(ch.value) ? ch.value.map((_, i) => `${name}.${i}`) : [];
  });
  return out;
}

/**
 * For each section of the page, where it is in the entry now (null: it was taken out). `count`: the sections both
 * started from; `page`, `now`: the changes (reshapes) that made each.
 */
export function sectionMap(count: number, page: Change[], now: Change[]): (number | null)[] {
  // what both have done so far is one history; from where they part, what each put in is its own
  let common = 0;
  while (common < page.length && common < now.length && JSON.stringify(page[common]) === JSON.stringify(now[common])) common++;
  const of = (ops: Change[], own: string) => names(count, ops, (n) => (n < common ? 'both' : own));
  const [a, b] = [of(page, 'page'), of(now, 'now')];
  return a.map((name) => (b.includes(name) ? b.indexOf(name) : null));
}

/** The section a path is in, or null. */
export const sectionIndexOf = (path: string): number | null => {
  const m = IN_SECTION.exec(path);
  return m ? Number(m[1]) : null;
};

/** The same path in section `i`. */
export const inSection = (path: string, i: number): string => path.replace(IN_SECTION, `sections.${i}`);
