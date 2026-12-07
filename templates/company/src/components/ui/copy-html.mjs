// The markup of the one shared copy control (CopyOpen.astro draws the same thing in pages; copy-open.ts is the only
// code that talks to the clipboard). Code that builds HTML as text calls copyButtonHtml() instead of writing its own
// button: the copy icon, the tick for 1.5 s after a copy (data-done), the words, and `data-copy` holding the text.
// Never use it on a form field or a secret: a password is never copied out by a button.
import { tickSvg } from './tick.mjs';

const COPY = '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>';

/** The copy glyph as an SVG string; the same drawing as Lucide's "copy". */
export const copySvg = (size = 14) =>
  `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${COPY}</svg>`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attrsOf = (a) => (typeof a === 'string' ? a : Object.entries(a ?? {}).map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`)).join(' '));

/**
 * A copy button as HTML.
 * @param {{ cls: string, value?: string, caption?: string, label?: string, attrs?: string | Record<string, string | true>, size?: number, hidden?: boolean }} o
 *   cls: the button's classes; value: the text to copy; caption: visible words, already escaped (leave out for an
 *   icon-only button); label: aria-label; attrs: extra attributes.
 */
export function copyButtonHtml({ cls, value = '', caption, label, attrs, size = 14, hidden = false }) {
  const extra = attrsOf(attrs);
  const body = `<span class="i-copy">${copySvg(size)}</span><span class="i-check">${tickSvg(size)}</span>` + (caption === undefined ? '' : `<span>${caption}</span>`);
  return `<button type="button" class="${cls}" data-copy="${esc(value)}"${extra ? ` ${extra}` : ''}${hidden ? ' hidden' : ''}${label ? ` aria-label="${esc(label)}"` : ''}>${body}</button>`;
}
