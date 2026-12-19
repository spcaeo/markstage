// In the page: swaps in what a drawing with unsaved changes changed (draft-view.ts asks for it). Two versions of the
// page's source are compared, the one shown and the new one, never the page as it stands: the site's scripts have
// changed that since (a class when a section came into view, a menu's own markup). What did not change is not touched:
//
//   - a section that is the same stays the very same element, also when it has moved or its number has changed;
//   - a section whose shape is the same gets only the words and attributes that changed (a tone, a picture), so it
//     does not blink, play its entrance again or lose its listeners;
//   - a section whose shape changed (a list, another variant) is put in anew, and its scripts run for it
//     (section-scripts.ts);
//   - anything outside the sections stays as it is until the save.
//
// The new page is read with DOMParser: nothing in it runs or loads until its section is in the page. It reads a
// <noscript> as a browser without scripts does, so that is made the text it is in a page that has them. Where the page
// and its source do not match up (no sections, sections drawn in several places) nothing is done and it says so.
import { knowScripts, runScripts } from './section-scripts';

/** What the page was last drawn from, and the drawing it shows (0: as it was loaded). */
export interface DrawState {
  source: Document | null;
  id: number;
  /** the fields whose words were put there by typing or by the editor since, so they are not the source's */
  typed: Set<Element>;
}

/** What is in a <noscript> is text in a page with scripts: kept so, also inside a <template> (which a script may put in). */
function quiet(root: Document | DocumentFragment): void {
  for (const el of root.querySelectorAll('noscript')) el.textContent = el.innerHTML;
  for (const t of root.querySelectorAll('template')) quiet(t.content);
}

const SECTION = '[data-ms-section]';
/** the page's sections, outermost only */
const sectionsOf = (doc: Document) => [...doc.querySelectorAll<HTMLElement>(SECTION)].filter((el) => !el.parentElement?.closest(SECTION));
const isEl = (n: Node): n is Element => n.nodeType === 1;

/** A section's source without its number, so one that only moved is the same. */
const keyOf = (el: Element) => el.outerHTML.replace(/ data-ms-section="\d+"/g, '').replace(/ data-ms-field="sections\.\d+\./g, ' data-ms-field="sections.');

/** The attributes of an inner element that change how it looks or what it says, not what a script made of it. */
const PLAIN = /^(?:class|style|src|srcset|sizes|alt|href|title|width|height|id|for|target|rel|datetime|loading|lang|dir|aria-[\w-]+|data-ms-[\w-]+|data-astro-[\w-]+)$/;

/** Can the attribute changes between `was` and `now` be made where the element stands? */
function plainChange(was: Element, now: Element, outer: boolean): boolean {
  if (outer || was.localName === 'astro-island') return true;
  for (const name of new Set([...was.getAttributeNames(), ...now.getAttributeNames()])) if (was.getAttribute(name) !== now.getAttribute(name) && !PLAIN.test(name)) return false;
  return true;
}

const inlineField = (el: Element) => ['text', 'rich', 'markdown'].includes(el.getAttribute('data-ms-kind') ?? '') && el.hasAttribute('data-ms-field');
/** an island its framework has taken over: it draws itself again from its attributes */
const taken = (el: Element) => el.localName === 'astro-island' && !el.hasAttribute('ssr');

/** The text and comments a page's source and the page itself may hold differently are only blanks. */
const kids = (el: Element) => [...el.childNodes].filter((n) => isEl(n) || (n.nodeType === 3 && (n.textContent ?? '').trim() !== ''));
const alike = (a: Node, b: Node) => a.nodeType === b.nodeType && (!isEl(a) || (a as Element).localName === (b as Element).localName);

/**
 * Makes `live` (drawn from `was`) what `now` is, in place; `dry` only says whether that can be done. False: their
 * shapes differ, or a script has set itself up on what changed. `typed`: it holds words typed over the source's.
 */
export function patch(live: Element, was: Element, now: Element, dry: boolean, typed: (el: Element) => boolean, outer = true): boolean {
  if (live.localName !== now.localName || was.localName !== now.localName) return false;
  if (!plainChange(was, now, outer)) return false;
  if (!dry) attributes(live, was, now);
  if (taken(live)) return true;
  const [a, b] = [[...was.childNodes], [...now.childNodes]];
  if (a.length === b.length && a.every((n, i) => n.isEqualNode(b[i]!)) && !typed(live)) return true;
  if (was.localName === 'script' || was.localName === 'style') return false;
  // a field's words: as the page draws them now, whatever was typed over them
  if (inlineField(now) && inlineField(live)) {
    // put in as they were read, never read a second time from text
    if (!dry && live.innerHTML !== now.innerHTML) live.replaceChildren(...b.map((x) => live.ownerDocument.importNode(x, true)));
    return true;
  }
  const [l, w, n] = [kids(live), kids(was), kids(now)];
  if (l.length !== w.length || w.length !== n.length) return false;
  for (let i = 0; i < n.length; i++) {
    if (!alike(l[i]!, w[i]!) || !alike(w[i]!, n[i]!)) return false;
    if (w[i]!.isEqualNode(n[i]!) && !(isEl(l[i]!) && typed(l[i] as Element))) continue;
    if (isEl(n[i]!)) {
      if (!patch(l[i] as Element, w[i] as Element, n[i] as Element, dry, typed, false)) return false;
    } else if (!dry) l[i]!.textContent = n[i]!.textContent;
  }
  return true;
}

/** Only what changed between the two sources: a class or a style a script put there stays. */
function attributes(live: Element, was: Element, now: Element): void {
  for (const name of new Set([...was.getAttributeNames(), ...now.getAttributeNames()])) {
    const [a, b] = [was.getAttribute(name), now.getAttribute(name)];
    if (a === b) continue;
    if (name === 'class') {
      const [x, y] = [a, b].map((v) => new Set((v ?? '').split(/\s+/).filter(Boolean)));
      for (const c of x!) if (!y!.has(c)) live.classList.remove(c);
      for (const c of y!) if (!x!.has(c)) live.classList.add(c);
    } else if (b === null) live.removeAttribute(name);
    else live.setAttribute(name, b);
  }
}

/** A new section, ready to go in: its scripts taken out to run once it is there, and nothing in it takes the focus. */
function fresh(doc: Document, now: Element): HTMLElement {
  const el = doc.importNode(now, true) as HTMLElement;
  for (const x of [el, ...el.querySelectorAll('[autofocus]')]) x.removeAttribute('autofocus');
  return el;
}

/** The styles the new page brings that this one has not (a component used for the first time). */
function styles(doc: Document, next: Document): void {
  const key = (el: Element) => el.getAttribute('data-vite-dev-id') ?? (el.localName === 'link' ? `link ${el.getAttribute('href')}` : `style ${el.textContent}`);
  const have = new Set([...doc.querySelectorAll('style, link[rel~="stylesheet"]')].map(key));
  for (const el of next.querySelectorAll('head style, head link[rel~="stylesheet"]')) if (!have.has(key(el))) doc.head.append(doc.importNode(el, true));
}

/** For each new section, the old one it is drawn from (-1: none): the same one first, then those left, in order. */
export function pairs(was: string[], now: string[]): number[] {
  const out = now.map(() => -1);
  const left = new Set(was.keys());
  const take = (j: number, i: number) => ((out[j] = i), left.delete(i));
  now.forEach((k, j) => left.has(j) && was[j] === k && take(j, j));
  now.forEach((k, j) => {
    if (out[j]! >= 0) return;
    const i = [...left].find((x) => was[x] === k);
    if (i !== undefined) take(j, i);
  });
  if (was.length === now.length) {
    // none was added or taken out: what is left changed where it stands
    now.forEach((_, j) => out[j]! < 0 && left.has(j) && take(j, j));
    now.forEach((_, j) => out[j]! < 0 && left.size && take(j, [...left][0]!));
  } else {
    // one added or taken out beside one that changed: the one that follows the same neighbour, if it is still free
    now.forEach((_, j) => {
      const i = j ? out[j - 1]! + 1 : 0;
      if (out[j]! < 0 && (!j || out[j - 1]! >= 0) && left.has(i)) take(j, i);
    });
  }
  return out;
}

/**
 * Shows the page `html` in place of the one shown. `base`: the source of the page as it was loaded, sent with the
 * first drawing. Returns why it could not be done, or null.
 */
export function draw(win: Window, state: DrawState, msg: { id: number; html: string; base?: string }): string | null {
  const doc = win.document;
  const parse = (t: string) => {
    const d = new (win as Window & typeof globalThis).DOMParser().parseFromString(t, 'text/html');
    quiet(d);
    return d;
  };
  const source = state.source ?? (msg.base === undefined ? null : parse(msg.base));
  if (!source) return 'no-source';
  const next = parse(msg.html);
  const [was, now, live] = [sectionsOf(source), sectionsOf(next), sectionsOf(doc)];
  if (!was.length || !now.length || live.length !== was.length) return 'no-match';
  const from = pairs(was.map(keyOf), now.map(keyOf));
  const inOrder = was.length === now.length && from.every((i, j) => i === j);
  const parent = live[0]!.parentElement;
  // sections that move, come or go need one place they all stand in
  if (!inOrder && (!parent || live.some((el) => el.parentElement !== parent))) return 'no-place';

  // where the reader is: the first section on the screen stays where it is, whatever happens above it
  const root = doc.documentElement;
  const at = live.findIndex((el) => el.getBoundingClientRect().bottom > 0);
  const tops = live.map((el) => el.getBoundingClientRect().top);
  const anchoring = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none';

  styles(doc, next);
  knowScripts(source);
  const typed = (el: Element) => [...state.typed].some((x) => el.contains(x));
  const standing = live.slice();
  const added: HTMLElement[] = [];
  const result = now.map((n, j) => {
    const i = from[j]!;
    const old = i < 0 ? null : live[i]!;
    if (old && patch(old, was[i]!, n, true, typed)) {
      patch(old, was[i]!, n, false, typed);
      return old;
    }
    const el = fresh(doc, n);
    added.push(el);
    if (old) old.replaceWith((standing[i] = el));
    return el;
  });
  if (!inOrder && parent) {
    const used = new Set(from);
    // a mark where the first one stands; each goes right after the one before it, and only if it is not there yet
    const mark = doc.createComment('');
    standing[0]!.before(mark);
    live.forEach((el, i) => !used.has(i) && el.remove());
    let last: ChildNode = mark;
    for (const el of result) {
      let after = last.nextSibling;
      // what stands between two sections (blanks, a script of the section's own) is stepped over
      while (after && after !== el && !(isEl(after) && result.includes(after as HTMLElement)) && (!isEl(after) || /^(?:script|style|link|template)$/.test((after as Element).localName))) after = after.nextSibling;
      if (after !== el) last.after(el);
      last = el;
    }
    mark.remove();
  }

  state.source = next;
  state.id = msg.id;
  state.typed.clear();
  if (at >= 0) {
    // the same section where it was; when it is gone, the one that took its place
    const j = from.indexOf(at) >= 0 ? from.indexOf(at) : Math.min(at, result.length - 1);
    const moved = inOrder || from[j] === at ? result[j]!.getBoundingClientRect().top - tops[at]! : 0;
    if (Math.abs(moved) >= 1 && win.scrollY > 0) win.scrollBy({ top: moved, behavior: 'instant' });
  }
  win.setTimeout(() => (root.style.overflowAnchor = anchoring), 100);
  if (added.length) runScripts(win, added, next);
  return null;
}
