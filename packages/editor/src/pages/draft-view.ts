// The page follows the panel before a save (issue #35). What is typed shows on the page at once (agent.ts); anything
// else (a tone, a variant, a picture, a list, a section put in or moved, an undo) is sent to the server that draws
// the preview after a short pause, and the page swaps in the sections that changed (agent side: draw.ts).
//
//   editor -> server  POST preview/:c/:id/draw { baseVersion, changes }   the page as it would be; nothing is kept
//   editor -> page    { markstage: 'page:draw', id, html, base? }         swap in what changed
//   page -> editor    { markstage: 'page:drawn', id, ok, busy?, failed?, fields }
//
// The rules: typing never asks for a drawing (what is typed in a box the page does not show waits until the writer
// leaves the box) and never has the page changed under it; a change while a drawing is on its way gives that one up,
// so a late answer never covers a newer one; whatever goes wrong, the page stays as it is and a save works as ever. A
// site whose page route does not show unsaved changes (@markstage/astro/draft) says so on the first drawing, and is
// not asked again.
//
// While the sections of the page stand elsewhere than the entry's (one was put in, moved or taken out), the page's
// paths name other sections: `placer` says which section is which (section-map.ts), so nothing typed on the page
// is written into another section's field, or lost.
import type { BoundField, Change } from './types';
import { inSection, reshapes, sectionIndexOf, sectionMap } from './section-map';

type Data = Record<string, unknown>;

/** What the server answers: the page, or `used: false` when the site does not draw unsaved changes. */
export type Drawn = { used: boolean; html?: string };

export interface DraftViewOptions {
  /** the entry as it is now; the file it is based on; the changes between the two, as a save sends them */
  data: () => Data;
  saved: () => Data;
  changes: () => Change[];
  version: () => string;
  /** the changes that turn one version of the entry into another (model.ts diffChanges) */
  diff: (from: Data, to: Data) => Change[];
  /** makes one change to a version of the entry (model.ts apply) */
  apply: (data: Data, ch: Change) => void;
  /** this change is on the page already: a text field the page shows, typed there or in the panel */
  inPlace: (ch: Change) => boolean;
  /** the writer types on the page now */
  typing: () => boolean;
  /** the text box the writer types in, when the change being made comes from one (null: a click, a drop, an undo) */
  box: () => { left: () => boolean } | null;
  draw: (changes: Change[], version: string, signal: AbortSignal) => Promise<Drawn>;
  post: (msg: { markstage: 'page:draw'; id: number; html: string; base?: string }) => void;
  /** the page shows `data` now; `fields`: what it binds */
  shown: (fields: BoundField[], data: Data) => void;
  /** the page broke while it took a drawing: it is loaded again, as it is saved */
  broken: () => void;
  /** no drawing is on its way any more, and the page was not changed: the site does not do it, or it went wrong */
  stopped: () => void;
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (t: unknown) => void };
}

/** The pause after a change before it is drawn, and how long a page that cannot take it now is left alone. */
export const PAUSE_MS = 400;
const BUSY_MS = 2000;
/** How long the server, and then the page, may take. */
const DRAW_MS = 30_000;
const PAGE_MS = 10_000;

/** The answers that mean "not here": an old or a plain server, no preview, an entry that is not such a page. */
const never = (e: { status?: number; code?: string }) => e.status === 404 || e.status === 405 || (e.status === 409 && ['no-preview', 'not-a-page', 'no-url', 'no-page'].includes(e.code ?? ''));

type Sent = { id: number; data: Data; shape: Change[] };

const copy = <T>(v: T): T => structuredClone(v);
const sectionsOf = (data: Data): unknown[] => (Array.isArray(data.sections) ? data.sections : []);
const kindOf = (section: unknown) => (section as { discriminant?: unknown } | null | undefined)?.discriminant;

export class DraftView {
  private on = true;
  /** the entry as the page in the frame shows it (as drawn, and what was typed on it since), and the section changes
   *  it was drawn with, since the page was loaded with `count` sections; `done`: those that are saved by now */
  private page: Data;
  private shape: Change[] = [];
  private done: Change[] = [];
  private count: number;
  /** the page as saved has been handed over: the first drawing compares with it */
  private base: string | null = null;
  private handed = false;
  private timer: unknown = null;
  private limit: unknown = null;
  private asking: AbortController | null = null;
  private seq = 0;
  private sent: Sent | null = null;
  /** handed to the page, which had not answered in its time: it may still */
  private lost: Sent | null = null;
  /** the entry changed while the page was taking a drawing */
  private again = false;
  private needs = '[]';
  private waitFor: { left: () => boolean } | null = null;
  private timers: NonNullable<DraftViewOptions['timers']>;

  private o: DraftViewOptions;

  constructor(o: DraftViewOptions) {
    this.o = o;
    this.page = copy(o.saved());
    this.count = sectionsOf(this.page).length;
    this.timers = o.timers ?? { set: (fn, ms) => window.setTimeout(fn, ms), clear: (t) => window.clearTimeout(t as number) };
  }

  private shapeNow = (): Change[] => [...this.done, ...this.o.changes().filter(reshapes)];

  /** Sections were put in, moved or taken out since the page was drawn: its paths name other sections. */
  get outOfStep(): boolean {
    return this.places.some((j, i) => j !== i) || sectionsOf(this.page).length !== sectionsOf(this.o.data()).length;
  }

  /** Where each section of the page is in the entry now; null: taken out, or another kind of section stands there. */
  get places(): (number | null)[] {
    const [page, now] = [sectionsOf(this.page), sectionsOf(this.o.data())];
    const at = sectionMap(this.count, this.shape, this.shapeNow());
    return page.map((one, i) => {
      const j = at[i] ?? null;
      return j !== null && j < now.length && kindOf(one) === kindOf(now[j]) ? j : null;
    });
  }

  /** Says of a path of the page what it is in the entry now; null when its section was taken out. */
  placer(): (path: string) => string | null {
    const places = this.places;
    return (path) => {
      const i = sectionIndexOf(path);
      const j = i === null ? null : (places[i] ?? null);
      return i === null ? path : j === null ? null : inSection(path, j);
    };
  }

  /** While out of step: the page shows `value` at its own `path` (typed there, or put there by the editor). */
  showing(path: string, value: unknown): void {
    if (sectionsOf(this.page)[sectionIndexOf(path) ?? -1]) this.o.apply(this.page, { op: 'set', path, value });
  }

  /** The entry as the page shows it now. */
  get shows(): Data {
    return this.page;
  }

  /** The page is about to be drawn with what it does not show yet: one waits its turn or is on its way. */
  get coming(): boolean {
    return this.on && (this.timer !== null || this.asking !== null || this.sent !== null);
  }

  /** The page reported in. `drawn`: it already took a drawing (the same page saying hello again), so nothing is new. */
  ready(drawn: number): void {
    if (drawn) return;
    this.drop();
    this.lost = null;
    this.page = copy(this.o.saved());
    this.shape = [];
    this.done = [];
    this.count = sectionsOf(this.page).length;
    this.handed = false;
    this.base = null;
    this.needs = '[]';
    this.follow();
  }

  /** The entry changed (an edit, a list, undo, redo, a file read again). */
  changed(): void {
    // the same sections again by another way (moved there and back by hand, put back after a save)
    if (this.outOfStep && JSON.stringify(sectionsOf(this.page)) === JSON.stringify(sectionsOf(this.o.data()))) this.shape = this.shapeNow();
    // handed to the page already: what it shows is known only once it answers, so the next one waits for that
    if (!this.sent) this.take();
    this.follow();
  }

  /** What was typed in place is on the page now, so undoing it is a change to draw (or to type back). */
  private take(): void {
    if (this.outOfStep) return;
    for (const ch of this.o.diff(this.page, this.o.data())) if (this.o.inPlace(ch)) this.o.apply(this.page, ch);
  }

  private follow(): void {
    if (!this.on) return;
    if (this.sent) this.again = true;
    else this.drop();
    const before = this.needs;
    this.look();
    const box = this.o.box();
    // typed in a box the page does not show: wait until the writer leaves it
    if (box && this.needs !== before) this.waitFor = box;
    if (!this.sent && this.needs !== '[]') this.arm(PAUSE_MS);
  }

  /** Saved: `sent` is in the file now, and what is pending starts from there. */
  saved(sent: Change[]): void {
    this.done.push(...copy(sent.filter(reshapes)));
  }

  private look(): void {
    this.needs = JSON.stringify(this.o.diff(this.page, this.o.data()));
  }

  /** Gives up the drawing on its way; its answer, if one still comes, is let go. */
  private drop(): void {
    this.timers.clear(this.timer);
    this.timer = null;
    this.timers.clear(this.limit);
    this.asking?.abort();
    this.asking = null;
    this.sent = null;
    this.again = false;
    this.seq++;
  }

  private arm(ms: number): void {
    this.timers.clear(this.timer);
    this.timer = this.timers.set(() => ((this.timer = null), void this.go()), ms);
  }

  private async go(): Promise<void> {
    if (this.waitFor?.left()) this.waitFor = null;
    if (this.waitFor || this.o.typing()) return this.arm(PAUSE_MS);
    this.look();
    if (!this.on || this.needs === '[]') return this.o.stopped();
    const seq = ++this.seq;
    const asking = (this.asking = new AbortController());
    this.limit = this.timers.set(() => asking.abort(), DRAW_MS);
    const data = copy(this.o.data());
    const shape = this.shapeNow();
    const version = this.o.version();
    const changes = copy(this.o.changes());
    try {
      if (!this.handed && this.base === null) {
        const r = await this.o.draw([], version, asking.signal);
        if (!r?.used || typeof r.html !== 'string') {
          this.on = false;
          this.drop();
          return this.o.stopped();
        }
        // kept even when a newer change came meanwhile: it is the page as saved
        if (this.o.version() === version) this.base = r.html;
        if (seq !== this.seq) return;
      }
      const r = await this.o.draw(changes, version, asking.signal);
      if (seq !== this.seq) return;
      this.timers.clear(this.limit);
      if (!r?.used || typeof r.html !== 'string') {
        this.asking = null;
        return this.o.stopped();
      }
      if (this.o.typing()) return this.arm(PAUSE_MS);
      const sent = (this.sent = { id: seq, data, shape });
      this.limit = this.timers.set(() => {
        this.drawn({ id: seq, ok: false, fields: [] });
        this.lost = sent;
      }, PAGE_MS);
      this.o.post({ markstage: 'page:draw', id: seq, html: r.html, ...(this.handed ? {} : { base: this.base! }) });
    } catch (e) {
      if (never(e as { status?: number; code?: string })) this.on = false;
      if (seq !== this.seq) return this.on ? undefined : (this.drop(), this.o.stopped());
      this.timers.clear(this.limit);
      this.asking = null;
      // busy, or overtaken by this person's other window: once more in a while; anything else is tried again with the
      // next change
      const { status, code } = e as { status?: number; code?: string };
      if (this.on && (status === 429 || (status === 409 && code === 'superseded'))) this.arm(BUSY_MS);
      else this.o.stopped();
    }
  }

  /** The page answered a drawing: it shows it, or it could not take it (the writer types, its sections are not its own). */
  drawn(msg: { id: number; ok: boolean; busy?: boolean; failed?: boolean; fields: BoundField[] }): void {
    const late = this.lost?.id === msg.id ? this.lost : null;
    const sent = late ?? this.sent;
    if (!sent || sent.id !== msg.id) return;
    if (late) this.lost = null;
    else {
      this.sent = null;
      this.asking = null;
      this.timers.clear(this.limit);
    }
    const again = this.again;
    if (!this.sent) this.again = false;
    if (msg.failed) {
      this.on = false;
      this.drop();
      this.needs = '[]';
      return this.o.broken();
    }
    if (!msg.ok) {
      if (late) return;
      this.take();
      if (msg.busy || again) this.arm(PAUSE_MS);
      else this.o.stopped();
      return;
    }
    this.handed = true;
    this.base = null;
    this.page = sent.data;
    this.shape = sent.shape;
    // the editor puts the words typed meanwhile on the page at once: they are on it too
    this.o.shown(msg.fields, copy(sent.data));
    this.take();
    this.look();
    if (!this.sent && this.needs !== '[]') this.arm(PAUSE_MS);
  }

  destroy(): void {
    this.on = false;
    this.drop();
  }
}
