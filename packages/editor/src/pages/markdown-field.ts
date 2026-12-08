// A markdown field typed in place (a value kept as Markdown, drawn as HTML: the prose section's body, docs/SECTIONS.md):
// the page sends the markup as drawn, and it is written back as Markdown. Blocks the person did not change keep their
// bytes (`was`, the value before), as the article body's do. Pure; no DOM, so tests run it in Node.
import { createConverter } from '@markstage/core';
import { parseHtml, toMarkdown } from '@markstage/core/html-tree';

// site paths are read against a made-up origin and given back as paths
const ORIGIN = 'https://markstage.invalid';
const local = (u: string) => (u.startsWith(`${ORIGIN}/`) ? u.slice(ORIGIN.length) : u);

let converter: ReturnType<typeof createConverter> | null = null;
const plain = () => (converter ??= createConverter({ packs: [] }));

/** The Markdown for `html` (the field as drawn after an edit); `was` is the stored value before it. */
export function markdownOfDrawn(html: string, was: string): string {
  const md = toMarkdown(parseHtml(html), { base: `${ORIGIN}/`, link: local, src: local });
  try {
    const out = plain().docToMd(plain().mdToDoc(md).doc as never, was);
    return was.endsWith('\n') ? out : out.replace(/\n+$/, '');
  } catch {
    return md;
  }
}
