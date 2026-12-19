// In the page: a section put in anew (draw.ts) gets its scripts. A browser runs a module once per page, so the script
// that set up the section when the page loaded would not see the new one. It runs once more here, for that section:
//
//   - the section's own scripts, and the site's component scripts elsewhere on the page (the dev server serves
//     each at its file's address), are loaded again under a new address; one the page never had is just loaded;
//   - while such a script runs, document.querySelector() and its kin find only what is in the new sections, so nothing
//     else on the page is set up twice; a listener it puts on the document, the body or the window is let go (the
//     first run's is still there); one that waits for the page to load is called at once; an element name already
//     defined stays; it cannot take the focus;
//   - a script that fails is left: the section is drawn, and the page as it was.
//
// A site that would rather do it itself listens for `markstage:section` on the document; event.target is the section.
// Custom elements and islands need nothing: the browser starts them when they are put in.

const MARK = 'data-ms-fresh';
/** addresses that are not the site's own component scripts: the dev server's client, packages, Markstage's agent */
const NOT_OURS = /^\/(?:@vite|@id|@react-refresh|node_modules|@fs\/.*\/node_modules|markstage)\b/;
const RUN_MS = 5000;
const WAITS = new Set(['DOMContentLoaded', 'load', 'readystatechange', 'pageshow', 'astro:page-load', 'astro:after-swap']);

/** The runs going on: what a script's own address, seen on the call stack, belongs to. */
const runs = new Map<string, Document>();
const patched = new WeakSet<Window>();
/** Vite leaves out of an address `t=` and thirteen digits (its own mark for "load again"). */
let stamp = 0;
const nextStamp = () => String((stamp = Math.max(stamp + 1, Date.now()))).slice(0, 13);

type Realm = Window & typeof globalThis;

/** Is the call made by a script of a run? Told by its address on the stack. */
function inRun(win: Realm): boolean {
  if (!runs.size) return false;
  const E = win.Error as ErrorConstructor & { stackTraceLimit?: number };
  const limit = E.stackTraceLimit;
  E.stackTraceLimit = 100;
  const stack = new E().stack ?? '';
  E.stackTraceLimit = limit;
  for (const token of runs.keys()) if (stack.includes(token)) return true;
  return false;
}

/** While a run goes on, its scripts see only the new sections (see above); every other call is the browser's own. */
function scope(win: Realm): void {
  if (patched.has(win)) return;
  patched.add(win);
  const doc = win.document;
  const within = (el: Element | null) => !!el?.closest(`[${MARK}]`);
  const wrap = <K extends 'querySelectorAll' | 'getElementsByClassName' | 'getElementsByTagName' | 'getElementsByName'>(name: K) => {
    const own = doc[name].bind(doc) as (s: string) => ArrayLike<Element>;
    (doc as unknown as Record<string, unknown>)[name] = (s: string) => {
      const found = own(s);
      return inRun(win) ? [...(found as unknown as Iterable<Element>)].filter(within) : found;
    };
  };
  wrap('querySelectorAll');
  wrap('getElementsByClassName');
  wrap('getElementsByTagName');
  wrap('getElementsByName');
  const one = doc.querySelector.bind(doc);
  const all = win.Document.prototype.querySelectorAll.bind(doc);
  doc.querySelector = ((s: string) => (inRun(win) ? ([...all(s)].find(within) ?? null) : one(s))) as Document['querySelector'];
  const byId = doc.getElementById.bind(doc);
  doc.getElementById = (id: string) => {
    const el = byId(id);
    return el && inRun(win) && !within(el) ? null : el;
  };
  for (const target of [win, doc, doc.documentElement, doc.body] as EventTarget[]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
      if (!inRun(win)) return add(type, fn, opts);
      if (!WAITS.has(type) || !fn) return;
      const ev = new win.Event(type);
      if (typeof fn === 'function') fn.call(target, ev);
      else fn.handleEvent(ev);
    }) as typeof target.addEventListener;
  }
  const define = win.customElements.define.bind(win.customElements);
  win.customElements.define = (name, ctor, opts) => {
    if (inRun(win) && win.customElements.get(name)) return;
    define(name, ctor, opts);
  };
  const focus = win.HTMLElement.prototype.focus;
  win.HTMLElement.prototype.focus = function (o?: FocusOptions) {
    if (!inRun(win)) focus.call(this, o);
  };
}

/** The address of a module to load again: on this origin and the site's own, or null. */
function again(win: Window, src: string | null, inSection: boolean): URL | null {
  if (!src) return null;
  let url: URL;
  try {
    url = new URL(src, win.location.href);
  } catch {
    return null;
  }
  if (url.origin !== win.location.origin || NOT_OURS.test(url.pathname)) return null;
  // outside the section only a component's own script: a plain file there may be anything (an analytics tag)
  return inSection || /[?&]type=script\b/.test(url.search) ? url : null;
}

/** The module scripts this page has run: an address is only marked "again" when it has been loaded before. */
const known = new Set<string>();
const addressOf = (s: Element) => s.getAttribute('src') ?? '';
export function knowScripts(source: Document): void {
  for (const s of source.querySelectorAll('script[type="module"][src]')) known.add(addressOf(s));
}

/** Runs what `sections` (just put in) need; `source` is the page they came with. Never throws. */
export function runScripts(win0: Window, sections: HTMLElement[], source: Document): void {
  const win = win0 as Realm;
  const doc = win.document;
  for (const el of sections) el.setAttribute(MARK, '');
  const own = sections.flatMap((el) => [...el.querySelectorAll('script')]);
  const load: (() => Promise<void>)[] = [];
  const seen = new Set<string>();
  const module = (url: URL, was: boolean) => () =>
    new Promise<void>((done) => {
      const token = nextStamp();
      const el = doc.createElement('script');
      el.type = 'module';
      if (was) {
        url.searchParams.set('t', token);
        runs.set(`t=${token}`, doc);
      }
      // the address as Vite writes it: `astro&type=script`, not `astro=&type=script`
      el.src = url.href.replace(/=(?=&|$)/g, '');
      const end = () => {
        win.clearTimeout(timer);
        runs.delete(`t=${token}`);
        el.remove();
        done();
      };
      const timer = win.setTimeout(end, RUN_MS);
      el.addEventListener('load', end);
      el.addEventListener('error', end);
      doc.head.append(el);
    });
  for (const s of own) {
    const type = (s.getAttribute('type') ?? '').toLowerCase();
    if (type && type !== 'module' && !/^(?:text|application)\/(?:java|ecma)script$/.test(type)) continue;
    const src = s.getAttribute('src');
    const url = again(win, src, true);
    if (type === 'module' && url) {
      if (!seen.has(url.href)) seen.add(url.href), load.push(module(url, known.has(addressOf(s))));
      known.add(addressOf(s));
      continue;
    }
    // a script parsed from text never runs: a new element with the same text does, named so it can be told
    load.push(
      () =>
        new Promise<void>((done) => {
          const token = `ms-section-${nextStamp()}`;
          const el = doc.createElement('script');
          for (const a of s.getAttributeNames()) el.setAttribute(a, s.getAttribute(a)!);
          if (!src) el.textContent = `${s.textContent}\n//# sourceURL=${token}.js`;
          runs.set(token, doc);
          const end = () => (runs.delete(token), done());
          if (src || type === 'module') {
            const timer = win.setTimeout(end, RUN_MS);
            for (const e of ['load', 'error']) el.addEventListener(e, () => (win.clearTimeout(timer), end()));
          }
          s.replaceWith(el);
          if (!src && type !== 'module') end();
        }),
    );
  }
  // the component scripts elsewhere on the page: a layout's that sets up every section it finds, and this section's own
  // when another like it comes first (Astro puts a component's script on the page once, with the first one)
  for (const s of source.querySelectorAll('script[type="module"][src]')) {
    const url = again(win, s.getAttribute('src'), false);
    if (url && !seen.has(url.href)) seen.add(url.href), load.push(module(url, known.has(addressOf(s))));
    known.add(addressOf(s));
  }
  void (async () => {
    try {
      if (load.length) scope(win);
      for (const run of load) await run();
    } catch {
      // the section is drawn all the same
    }
    for (const el of sections) {
      el.removeAttribute(MARK);
      el.dispatchEvent(new win.CustomEvent('markstage:section', { bubbles: true }));
    }
  })();
}
