// The page editor: a JSON entry with sections (a marketing page) edited on the real rendered page. The page is drawn
// by the site in editor mode in a frame; text and rich text are edited where they stand (agent.ts), a section's other
// fields in the side panel from the schema (fields.ts, open only while a section is selected), the sections in the
// outline (outline.ts), and the page-level values in the shell's Page settings drawer (settings.ts). Saving sends
// only the changes made (core's JSON engine writes just those characters). The shell mounts it for
// #/p/<collection>/<id> (host.ts MountPageEditor).
import { ApiError, getEntry, type Entry } from '../api';
import { lockField, mayChange, mayChangeAll } from '../field-access';
import { toast } from '../host';
import { hasPageBox, setOpenPage, typeKey, valueAt } from '../page-types';
import { collection, config } from '../runtime';
import { pageBox } from '../settings/page-box';
import { topicBox } from '../settings/topic-box';
import { topicsOn } from '../topics';
import { h, iconBtn } from '../panel-form';
import { ic } from '../icons';
import { drawDraft, getSchema, saveChanges } from './api';
import { pagesAi } from './ai';
import { DraftView } from './draft-view';
import { sectionIndexOf } from './section-map';
import { drawField, shapeKey, type FieldsCtx } from './fields';
import { PageFrame } from './frame';
import { DETAILS, drawDetails } from './details';
import { frameFields, topFieldOf } from './frame-fields';
import { CanvasDrop } from './canvas-drop';
import { copiesOf, detach, markerOf, syncedNote } from './library';
import { apply, diffChanges, getAt, PageModel } from './model';
import { Outline, sectionKind, sectionLabel, sectionLock } from './outline';
import { partIndexOf, PartsOutline, settingsPageOf } from './parts';
import { place, type PlaceCtx } from './place';
import { sectionPicture } from './pictures';
import { typedBox } from './typed-box';
import { WAIT_MS, WAIT_START, waitStep, waitWords, type WaitEvent, type WaitState } from './wait';
import { fieldOf, humanize, rootField } from './schema';
import { drawPageFields, pageSettings } from './settings';
import { drawSharing, hasSharing, sharingCtx } from './sharing';
import { pressOnEditor } from './keys';
import { markdownOfDrawn } from './markdown-field';
import { PAGE_CSS } from './styles';
import type { BoundField, PageEditorHandle, PageHost } from './types';

export type { PageHost, PageEditorHandle } from './types';
export { pagePictures } from './pictures';

const index = (v: string | undefined) => (v !== undefined && /^\d+$/.test(v) ? Number(v) : null);

/** Keys a site keeps out of the editor (`hiddenFields` in its collection config): a key name, or a dotted path with * for list items. */
function hiddenMatcher(list: string[]): (path: string) => boolean {
  const names = new Set(list.filter((k) => !k.includes('.')));
  const paths = list.filter((k) => k.includes('.')).map((k) => new RegExp(`^${k.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\\\.\*(?=\\\.|$)/g, '\\.\\d+').replace(/\*/g, '[^.]+')}$`));
  return (path) => names.has(path.slice(path.lastIndexOf('.') + 1)) || paths.some((re) => re.test(path));
}

/** What the person may change on the page (read-only, or a role that changes some fields only), for PageModel. */
function accessOf(e: Entry): Parameters<PageModel['setAccess']>[0] {
  if (mayChangeAll(e.can)) return null;
  const why = e.can?.edit === false ? 'You can read this page but not change it.' : null;
  return {
    may: (path) => mayChange(e.can, path),
    why: (path) => why ?? (path === 'sections' || path.startsWith('sections.') ? 'Your role can’t change this page’s sections.' : 'Your role can’t change this.'),
  };
}

export function mountPageEditor(host: HTMLElement, ctx: PageHost): PageEditorHandle {
  if (!document.getElementById('msp-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'msp-style', textContent: PAGE_CSS }));
  let entry = ctx.entry;
  const model = new PageModel((entry.data ?? {}) as Record<string, unknown>, entry.version);
  model.setAccess(accessOf(entry));
  let root = rootField(null, model.data);
  let bound: BoundField[] = [];
  let shape = shapeKey(model.data);
  let saving = false;
  let destroyed = false;
  const info = collection(entry.collection) as (ReturnType<typeof collection> & { hiddenFields?: string[] }) | undefined;
  const hidden = hiddenMatcher(info?.hiddenFields ?? []);

  // the site's settings as a page: its named parts take the place of the sections (parts.ts)
  const parts = settingsPageOf(entry.collection, entry.id)?.parts ?? null;
  // the entry's own fields the collection declares (an author's name, bio and photo): the panel's Details (?ps=details)
  const topFields = info?.pageSettings?.fields ?? [];
  const isTop = (path: string) => topFieldOf(topFields, path) !== null;
  const sectionOfPath = (path: string) => (isTop(path) ? null : parts ? partIndexOf(parts, path) : sectionIndexOf(path));
  const params = () => ctx.params();
  const selected = () => index(params().sec);
  const detailsOpen = () => topFields.length > 0 && params().ps === DETAILS && selected() === null;
  // the page's search result and share card (the collection's seo and social settings): the panel's other state (?ps=1)
  const sharingKeys = hasSharing(info?.pageSettings) ? info!.pageSettings! : null;
  const sharingOpen = () => !!sharingKeys && params().ps === '1' && selected() === null;
  /** the page's own settings: the Details or Search and sharing, opened or closed by its button */
  const togglePanel = (ps: string, open: () => boolean) => () => {
    ctx.go({ ps: open() ? null : ps, sec: null, f: null, add: null }, true);
    outline.draw();
    drawPanel(true);
  };
  const adding = () => index(params().add);

  // --- layout: outline | page
  const wrap = h('div', 'msp');
  const side = h('aside', 'msp-side');
  const stage = h('div', 'msp-stage');
  stage.tabIndex = -1; // takes the keyboard back from the page (the frame's ⌘S)
  stage.append(h('p', 'msp-note', parts ? 'Click any text on the page to edit it. Click a picture or a link for its other fields, or pick a part on the left.' : model.may('sections') ? 'Click any text on the page to edit it. Click a section, a picture or a link for its other fields.' : `${model.refuse('sections')} Click a section, a picture or a link to see its fields.`));
  wrap.append(side, stage);
  host.append(wrap);

  // --- while the page has not reported in (wait.ts): a quiet notice, one automatic retry, then Try again
  const waitEl = h('div', 'msp-wait');
  waitEl.setAttribute('role', 'status');
  let wait: WaitState = WAIT_START;
  let waitTimer = 0;
  function drawWait(): void {
    const w = waitWords(wait);
    waitEl.hidden = !w;
    waitEl.replaceChildren();
    if (!w) return;
    const box = h('div', 'msp-wait__box');
    if (!w.button) box.append(h('span', 'msp-wait__spin'));
    box.append(h('p', 'msp-wait__text', escapeHtml(w.text)));
    if (w.button) {
      const b = h('button', 'ms-btn ms-btn--sm', escapeHtml(w.button));
      b.type = 'button';
      b.addEventListener('click', () => waitOn('try-again'));
      box.append(b);
    }
    waitEl.append(box);
  }
  function waitOn(e: WaitEvent): void {
    if (destroyed) return;
    const r = waitStep(wait, e);
    wait = r.state;
    drawWait();
    window.clearTimeout(waitTimer);
    if (wait.phase === 'waiting') waitTimer = window.setTimeout(() => waitOn('timeout'), WAIT_MS);
    if (r.reload) void openFrame();
  }
  /** The frame on a fresh preview URL (in production: a fresh one-time ticket on the way in). */
  async function openFrame(): Promise<void> {
    try {
      const { url } = await ctx.previewUrl();
      if (destroyed) return;
      frame.open(url);
      waitOn('open');
      ctx.changed();
    } catch (err) {
      if (destroyed) return;
      ctx.setStatus('error');
      ctx.banner.show('error', `The page cannot be shown: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const outline: Pick<Outline, 'el' | 'draw' | 'destroy' | 'libItem'> = parts ? new PartsOutline({ parts, selected, select: (i) => select(i, null) }) : new Outline({
    model,
    collection: entry.collection,
    root: () => root,
    selected,
    select: (i) => select(i, null),
    adding,
    scroller: side,
    setAdding: (i) => {
      ctx.go({ add: i === null ? null : String(i), ins: null });
      outline.draw();
    },
    lockOpen: () => index(params().lock),
    setLockOpen: (i) => ctx.go({ lock: i === null ? null : String(i) }),
    place: (it, i) => void place(placeCtx, it, i),
    placing: () => params().ins ?? null,
    setPlacing: (id) => {
      ctx.go({ ins: id });
      outline.draw();
    },
    sharing: sharingKeys ? { open: sharingOpen, toggle: togglePanel('1', sharingOpen) } : undefined,
    details: topFields.length ? { open: detailsOpen, toggle: togglePanel(DETAILS, detailsOpen) } : undefined,
  });
  const sectionAt = (i: number) => (model.get('sections') as Parameters<typeof sectionLabel>[0][] | undefined)?.[i];
  const placeCtx: PlaceCtx = {
    model,
    save: () => save(),
    refusal: () => refused,
    refresh: async () => {
      const fresh = await getEntry(entry.collection, entry.id);
      model.absorb((fresh.data ?? {}) as Record<string, unknown>, fresh.version);
    },
    select: (i) => select(i, null),
    done: () => {
      ctx.go({ add: null, ins: null });
      outline.draw();
    },
    label: (i) => sectionLabel(sectionAt(i), i),
  };
  // what the page is and how the site lays it out (settings/page-box.ts), above its sections; its type's locks
  // hold on the rows (page-types.ts lockRules), saved and pending
  const pageEdits = pageSettings(model, () => model.savedData);
  const box = hasPageBox(entry.collection) ? pageBox({ collection: entry.collection, edits: { get: pageEdits.get, set: pageEdits.set, may: (p) => model.may(p) }, id: () => entry.id, savedType: () => valueAt(model.savedData, typeKey()), dirty: () => model.dirty }) : null;
  setOpenPage('page', { collection: entry.collection, types: () => [valueAt(model.savedData, typeKey()), model.get(typeKey())] });
  const offBox = box ? model.onChange(() => box.sync()) : () => {};
  if (box) side.append(box.el);
  // its topic and links (settings/topic-box.ts), under it
  const topic = topicsOn(entry.collection) ? topicBox({ collection: entry.collection, id: () => entry.id }) : null;
  if (topic) side.append(topic.el);
  side.append(outline.el);
  const sideShown = () => wrap.classList.toggle('is-outline-hidden', params().o === '0');
  const toggle = iconBtn('layers', 'Show or hide the sections', () => {
    ctx.go({ o: params().o === '0' ? null : '0' });
    sideShown();
  });
  toggle.classList.add('msp-side__toggle');
  wrap.append(toggle);
  sideShown();

  // --- the page
  // The page shows the file as it was drawn. Once sections were added, moved or deleted and the page not drawn again,
  // its paths name other sections than the entry's. Until it is drawn it waits (page:wait): nothing new is typed or
  // picked on it, and what is being typed goes to the section it is in (DraftView.placer). When no drawing comes (the
  // site did not ask for it, the page cannot be drawn, no answer within HELD_MS) it is let go: what is typed then goes
  // to the right section too, until a save draws the page again.
  let pageFields: BoundField[] = [];
  let replaced = false; // another file is open (read again): the page is loaded again, and nothing of the old one counts
  let paused = false;
  let letGo = false;
  let told = false;
  let pauseTimer = 0;
  let stepFor = '';
  const HELD_MS = 6000;
  const outOfStep = () => replaced || view.outOfStep;
  const redrawing = () => replaced || view.coming || awaitFresh || stale;
  const placer = (): ((path: string) => string | null) => (replaced ? () => null : view.placer());
  type Values = Record<string, unknown>;
  /** The values of the fields typed in place, by the page's paths: as the page shows them, or as they are now. */
  const inlineFields = () => bound.filter((f) => f.kind === 'text' || f.kind === 'rich');
  const shownValues = (): Values => Object.fromEntries(inlineFields().map((f) => [f.path, getAt(view.shows, f.path) ?? '']));
  function sendValues(): void {
    const out = outOfStep();
    const place = placer();
    const values: Values = {};
    for (const f of inlineFields()) {
      const at = place(f.path);
      if (at === null) continue;
      values[f.path] = getAt(model.data, at) ?? '';
      if (out && !f.format) view.showing(f.path, values[f.path]);
    }
    frame.post({ markstage: 'page:values', values });
  }
  /**
   * The page is editable: what it binds, each field's value as the page shows it (`shown`), and the ones this person
   * may not change; then the values as they are now, so what was typed meanwhile shows on the page too.
   */
  function pageOn(fields: BoundField[], shown?: Values): void {
    pageFields = fields;
    paused = false;
    told = false;
    window.clearTimeout(pauseTimer);
    // the page's word on what it binds is a hint: only fields the editor's own schema has in a section (S2)
    bound = frameFields(fields, root, outOfStep() ? view.shows : model.data, hidden, parts?.map((p) => p.key) ?? null, topFields);
    // the fields the person may not change are not edited in place (a click shows them, greyed, in the panel), nor are
    // those of a section that was taken out
    const place = placer();
    const locked = bound.filter((f) => !model.may(place(f.path) ?? '') || place(f.path) === null);
    frame.post({ markstage: 'page:on', values: shown ?? shownValues(), locked: locked.map((f) => f.path), plain: bound.filter((f) => f.kind === 'text' && isTop(f.path)).map((f) => f.path) });
    sendValues();
  }
  /** After a change, or when a drawing will not come: the page waits, goes on, or takes the values as they are now. */
  function pageFollows(shown?: Values): void {
    if (!pageFields.length) return;
    const out = outOfStep();
    const step = out ? JSON.stringify(view.places) : '';
    if (step !== stepFor) letGo = false;
    const moved = step !== stepFor;
    stepFor = step;
    if (out && redrawing() && !letGo) {
      if (paused && !moved) return;
      frame.post({ markstage: 'page:wait', gone: view.places.flatMap((j, i) => (j === null ? [i] : [])) });
      if (!paused) told = false;
      paused = true;
      window.clearTimeout(pauseTimer);
      if (!replaced) pauseTimer = window.setTimeout(noDrawing, HELD_MS);
    } else if (paused || (out && moved)) pageOn(pageFields, shown);
    else sendValues();
  }
  function noDrawing(): void {
    if (destroyed || !paused || replaced) return;
    letGo = true;
    pageFollows();
  }
  const frame = new PageFrame(stage, {
    drawn: (msg) => view.drawn(msg),
    ready: (fields, _sections, drawn) => {
      if (!drawn) {
        typedHere.clear();
        replaced = false;
        stepFor = '';
      }
      view.ready(drawn);
      pageOn(fields);
      if (outOfStep()) pageFollows();
      const sel = selected();
      if (params().f) revealPath(params().f!);
      else if (sel !== null) revealSection(sel);
    },
    edit: (path, value, drawn) => {
      const kind = bound.find((f) => f.path === path)?.kind;
      if (kind !== 'text' && kind !== 'rich' && kind !== 'markdown') return;
      // a markdown field's value comes as drawn while typing, and as stored when the typing is undone (Escape)
      if (drawn && kind !== 'markdown') return;
      // the section it was typed in, wherever that is now
      const at = placer()(path);
      if (at === null) return toast(replaced ? 'The page is being loaded again: what you typed on it just now was not kept.' : 'The section you were typing in was taken out, so the last words typed there were not kept. Undo (⌘Z) brings the section back.', 'info');
      // a markdown field comes as drawn: it is written back as Markdown, its untouched blocks as they were
      const typed = drawn ? markdownOfDrawn(value, String(model.get(at) ?? '')) : value;
      if (outOfStep()) view.showing(path, typed);
      else if (kind === 'markdown') typedHere.set(path, typed);
      model.change({ op: 'set', path: at, value: typed });
      // the panel follows, but the caret stays on the page
      if (sectionOfPath(at) !== selected() || params().f !== at) select(sectionOfPath(at), at, false);
    },
    pick: (path) => {
      if (paused || !bound.some((f) => f.path === path)) return;
      const at = placer()(path);
      if (at !== null) select(sectionOfPath(at), at, false, true);
      else tellTakenOut();
    },
    section: (i) => {
      if (paused) return;
      const at = outOfStep() ? (view.places[i] ?? null) : i;
      if (at !== null) select(at, null, false);
      else tellTakenOut();
    },
    waiting: () => {
      if (!told) toast('The page is being drawn again with its sections as they are now: type on it again in a moment.', 'info');
      told = true;
    },
    editing: (on) => {
      typing = on;
      redrawWhenIdle();
    },
    // ⌘S pressed on the page: a page can say so but not prove it (any script there can send it, S2), so it never
    // saves. The keyboard comes back to the editor, where the person's own ⌘S saves.
    save: () => {
      if (document.activeElement !== frame.el) return;
      stage.focus({ preventScroll: true });
      toast('Press ⌘S again to save.', 'info');
    },
    // ⌘Z, ⇧⌘Z, Ctrl+Y, ⌘K and ? pressed on the page: only while the page has the keyboard (keys.ts)
    key: (key, shift) => document.activeElement === frame.el && pressOnEditor(key, shift),
    stale: () => siteChanged(),
    rects: (rects, height) => drop.rectsAre(rects, height),
    shown: () => waitOn('ready'),
    expired: () => waitOn('expired'),
  });
  stage.append(waitEl);
  drawWait();
  // a Library section dragged from the outline onto the page lands there (canvas-drop.ts)
  const drop = new CanvasDrop({
    stage,
    frame,
    model,
    item: (id) => outline.libItem(id),
    place: (it, i) => void place(placeCtx, it, i),
    label: placeCtx.label,
    lockOf: (i) => sectionLock(sectionAt(i)),
    outOfStep: () =>
      !outOfStep() ? null : redrawing() ? 'The page is being drawn again with its sections as they are now: drop it here in a moment.' : 'The page still shows the sections where they were: save (⌘S) first, then drop it here, or drop it in the Sections list.',
  });

  // The page is drawn again only when it must be, and never under the writer's hands. In dev the page skips the
  // dev server's reloads and says 'page:stale' instead (agent.ts). After a save whose changes were all typed in place
  // the page already shows them, so the notice that follows is our own save's and is let go; after any other save
  // the page is drawn again once that notice says the site has the new file (or after FRESH_MS without one, as on a
  // preview server); a notice at any other time is a change from elsewhere (another tab, an edit to the site's code).
  // The redraw waits until the writer has stopped typing on the page and paused for IDLE_MS.
  let typing = false;
  let lastEdit = 0;
  let stale = false;
  let idleTimer = 0;
  let freshTimer = 0;
  let awaitFresh = false;
  let ownSaveUntil = 0;
  const IDLE_MS = 1500;
  const FRESH_MS = 8000;
  const OWN_SAVE_MS = 15000;
  const shownInPlace = (ch: (typeof model.changes)[number]) => ch.op === 'set' && typeof ch.value === 'string' && bound.some((f) => f.path === ch.path && (f.kind === 'text' || f.kind === 'rich'));
  // what is not typed in place (a tone, a picture, a list, an undo) shows on the page too, before a save: the preview
  // draws the page with the unsaved changes and the page swaps in what changed (draft-view.ts)
  const typedHere = new Map<string, string>(); // the Markdown fields as typed on the page, until it is drawn again
  const boxes = typedBox();
  const view = new DraftView({
    data: () => model.data,
    saved: () => model.savedData,
    changes: () => model.changes,
    version: () => model.version,
    diff: diffChanges,
    apply,
    stopped: noDrawing,
    inPlace: (ch) => !replaced && ch.op === 'set' && ((shownInPlace(ch) && !bound.find((f) => f.path === ch.path)!.format) || typedHere.get(ch.path) === ch.value),
    typing: () => typing,
    box: boxes.now,
    draw: (changes, version, signal) => drawDraft(entry.collection, entry.id, changes, version, signal),
    post: (msg) => frame.post(msg),
    shown: (fields) => {
      typedHere.clear();
      pageOn(fields);
      if (outOfStep()) pageFollows();
    },
    broken: () => frame.reload(),
  });
  // a settings page is drawn all over the site, not in sections of its own
  if (parts) view.destroy();
  function saved(sent: typeof model.changes): void {
    // the saved type's checks, and its locks alone now (the rows' pills)
    box?.recheck();
    topic?.recheck();
    outline.draw();
    view.saved(sent);
    if (!outOfStep() && sent.every(shownInPlace)) {
      ownSaveUntil = Date.now() + OWN_SAVE_MS;
      return;
    }
    awaitFresh = true;
    pageFollows();
    window.clearTimeout(freshTimer);
    freshTimer = window.setTimeout(() => siteChanged(), FRESH_MS);
  }
  function siteChanged(): void {
    if (!awaitFresh && Date.now() < ownSaveUntil) return;
    awaitFresh = false;
    window.clearTimeout(freshTimer);
    stale = true;
    redrawWhenIdle();
  }
  function redrawWhenIdle(): void {
    window.clearTimeout(idleTimer);
    if (!stale || destroyed) return;
    const wait = lastEdit + IDLE_MS - Date.now();
    if (typing || wait > 0) {
      idleTimer = window.setTimeout(redrawWhenIdle, typing ? IDLE_MS : wait);
      return;
    }
    stale = false;
    frame.reload();
  }

  // --- the panel: a section's fields, open only while a section is selected
  const panel = ctx.panel;
  panel.innerHTML = `<header class="ms-panel__head"><h2 class="ms-panel__title"></h2><button type="button" class="ms-iconbtn ms-panel__close" aria-label="Close (Esc)" title="Close (Esc)">${ic('x', 16)}</button></header><div class="ms-panel__body msp-panel"></div>`;
  panel.setAttribute('aria-label', 'Section fields');
  panel.querySelector('.ms-panel__close')!.addEventListener('click', () => select(null, null));
  const onPanelKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    select(null, null);
  };
  panel.addEventListener('keydown', onPanelKey);
  const title = panel.querySelector<HTMLElement>('.ms-panel__title')!;
  const body = panel.querySelector<HTMLElement>('.ms-panel__body')!;
  let syncs: (() => void)[] = [];
  const open = new Set<string>();
  const mediaBase = (config().media?.url ?? '/').replace(/\/?$/, '/');
  const fctx: FieldsCtx = {
    model,
    get root() {
      return root;
    },
    entryUrl: entry.url ?? '/',
    entryId: entry.id,
    host: ctx,
    mediaUrl: (src) => (/^(https?:)?\/\//.test(src) || src.startsWith('/') ? src : mediaBase + src),
    open,
    hidden,
    restructure: () => drawPanel(),
    // AI alt text for image fields: its own params (suggest=alt&field=<path>)
    ai: pagesAi({
      params,
      go: (p, push) => ctx.go(p, push),
      redraw: () => syncs.forEach((s) => s()),
      entry: { collection: entry.collection, id: entry.id },
      readOnly: (path) => {
        const why = model.refuse(path);
        return why ? `${why} The suggestion can’t be used here.` : null;
      },
    }),
  };
  /** the params other than an AI suggestion's: when only that changes, the panel keeps its fields (and the focus) */
  const placeParams = () => JSON.stringify(Object.entries(params()).filter(([k]) => k !== 'suggest' && k !== 'field'));
  let drawnFor = placeParams();

  function showPanel(on: boolean): void {
    panel.classList.toggle('is-open', on);
    panel.inert = !on;
    panel.setAttribute('aria-hidden', String(!on));
  }

  function drawPanel(focus = false): void {
    drawnFor = placeParams();
    fctx.ai!.follow();
    syncs = [];
    body.replaceChildren();
    const sel = selected();
    const data = model.data;
    if (detailsOpen()) return drawDetailsPanel(focus);
    if (sharingKeys && sharingOpen()) return drawSharingPanel(focus);
    const list = Array.isArray(data.sections) ? (data.sections as { discriminant?: unknown }[]) : [];
    shape = shapeKey(model.data);
    if (parts) return drawPartPanel(sel === null ? undefined : parts[sel], focus);
    if (sel === null || !list[sel]) {
      showPanel(false);
      return;
    }
    const kind = sectionKind(list[sel]);
    panel.setAttribute('aria-label', 'Section fields');
    // the person may not change the sections: the panel shows the fields greyed out, with why once
    body.classList.remove('is-locked');
    const frozen = model.refuse('sections');
    if (frozen) lockField(body, frozen);
    title.innerHTML = `<span class="msp-panel__pic">${sectionPicture(kind)}</span><span></span>`;
    title.querySelector('span:last-child')!.textContent = `${humanize(kind)} section`;
    // a synced copy: where it comes from, and apply / undo / detach
    if (markerOf(list[sel])) {
      const note = syncedNote({ model, index: sel, entry: () => entry, save, reload });
      body.append(note.el);
      syncs.push(note.sync);
    }
    // the section's own fields, straight in the panel (its kind is the title)
    // (only the fields it has, and those the schema fills in or needs: listedInPanel)
    const f = fieldOf(root, `sections.${sel}.value`, data);
    const sparse: FieldsCtx = { ...fctx, sparse: true };
    if (f?.type === 'object') for (const [k, sub] of Object.entries(f.fields)) drawField(body, `sections.${sel}.value.${k}`, sub, k, sparse, syncs);
    else if (f) drawField(body, `sections.${sel}.value`, f, sel, sparse, syncs);
    showPanel(true);
    revealField(params().f, focus);
  }

  /** The page's Google result and share card (the panel's state when no section is selected and ps=1). */
  function drawSharingPanel(focus: boolean): void {
    title.textContent = 'Search and sharing';
    body.classList.remove('is-locked');
    panel.setAttribute('aria-label', 'Search and sharing');
    const sctx = sharingCtx({ model, saved: () => model.savedData, url: entry.url ?? null, mediaUrl: fctx.mediaUrl });
    const drawn = drawSharing(body, sharingKeys!, sctx, info?.titleKey ?? 'title');
    syncs.push(...drawn.syncs);
    showPanel(true);
    if (focus) drawn.focus();
  }

  /** The entry's own fields the collection declares (details.ts); a field picked on the page is shown and focused. */
  function drawDetailsPanel(focus: boolean): void {
    title.textContent = 'Details';
    body.classList.remove('is-locked');
    panel.setAttribute('aria-label', 'Details');
    const sctx = sharingCtx({ model, saved: () => model.savedData, url: entry.url ?? null, mediaUrl: fctx.mediaUrl });
    const drawn = drawDetails(body, topFields, sctx);
    syncs.push(...drawn.syncs);
    showPanel(true);
    const at = params().f;
    if (at) revealField(topFieldOf(topFields, at)?.key ?? at, focus);
    else if (focus) drawn.focus();
  }

  /** A part of the settings page: its fields straight in the panel (its name is the title). */
  function drawPartPanel(part: { key: string; label: string } | undefined, focus: boolean): void {
    if (!part) return showPanel(false);
    body.classList.remove('is-locked');
    const frozen = model.refuse(part.key);
    if (frozen) lockField(body, frozen);
    title.textContent = part.label;
    panel.setAttribute('aria-label', 'Part fields');
    const f = fieldOf(root, part.key, model.data);
    if (f?.type === 'object') for (const [k, sub] of Object.entries(f.fields)) drawField(body, `${part.key}.${k}`, sub, k, fctx, syncs);
    else if (f) drawField(body, part.key, f, part.label, fctx, syncs);
    showPanel(true);
    revealField(params().f, focus);
  }

  const tellTakenOut = () => toast('This section was taken out. The page shows it until it is drawn again, after a save (⌘S).', 'info');

  /** Shows a field on the page, where the page has it. */
  function revealPath(path: string): void {
    const place = placer();
    const at = outOfStep() ? bound.find((f) => place(f.path) === path)?.path : path;
    if (at) frame.post({ markstage: 'page:reveal', path: at });
  }

  /** Shows section `i` on the page; a part has no outer element of its own, so its first field is shown. */
  function revealSection(i: number): void {
    if (!parts) {
      const at = outOfStep() ? (replaced ? -1 : view.places.indexOf(i)) : i;
      return void (at >= 0 && frame.post({ markstage: 'page:reveal', section: at }));
    }
    const at = bound.find((b) => partIndexOf(parts, b.path) === i);
    if (at) frame.post({ markstage: 'page:reveal', path: at.path });
  }

  /** Opens the lists holding `path` and scrolls the panel to its field (`focus`: and puts the caret in it). */
  function revealField(path: string | undefined, focus = false): void {
    if (!path) return;
    let el: HTMLElement | null = null;
    for (let p = path; p; p = p.replace(/\.?[^.]+$/, '')) {
      el = body.querySelector<HTMLElement>(`[data-path="${CSS.escape(p)}"]`);
      if (el) break;
    }
    if (!el) return;
    for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) {
      (d as HTMLDetailsElement).open = true;
      if (d instanceof HTMLElement && d.dataset.path) open.add(d.dataset.path);
    }
    el.scrollIntoView({ block: 'nearest' });
    el.classList.remove('msp-flash');
    void el.offsetWidth;
    el.classList.add('msp-flash');
    if (focus) el.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true });
  }

  /**
   * Selects a section (and a field in it). `reveal`: scroll the page to it too; `focus`: put the caret in its panel
   * field (not while the writer types on the page).
   */
  function select(i: number | null, field: string | null, reveal = true, focus = reveal): void {
    // a field of the entry's own (not in a section) opens the Details
    const top = i === null && field !== null && isTop(field);
    const same = i === selected() && (field ?? undefined) === params().f && !sharingOpen() && detailsOpen() === top;
    // an AI suggestion goes with the section it is in; the page's own settings give way to the section
    ctx.go({ sec: i === null ? null : String(i), f: field, ps: top ? DETAILS : null, ...(i === selected() ? {} : { suggest: null, field: null }) });
    if (!same) {
      outline.draw();
      drawPanel(focus && !!field);
    } else revealField(field ?? undefined, focus);
    if (reveal && field) revealPath(field);
    else if (reveal && i !== null) revealSection(i);
  }

  // --- changes
  model.onChange((why) => {
    lastEdit = Date.now();
    ctx.changed();
    const next = shapeKey(model.data);
    // a list or a section changed (or undo, or a fresh file): draw again; else just refresh the inputs and titles. A
    // list's own reorder, delete or duplicate (why 'list') draws its rows itself and keeps the focus on them.
    if (why === 'list') {
      shape = next;
      for (const s of syncs) s();
    } else if (next !== shape || why !== 'edit') drawPanel();
    else for (const s of syncs) s();
    outline.draw();
    if (why === 'load') replaced = true;
    const shown = shownValues();
    view.changed();
    pageFollows(shown);
  });

  /** the server's words for the last save it refused (place.ts takes a Library copy out again with them) */
  let refused: string | null = null;
  async function save(): Promise<boolean> {
    if (!model.dirty) return true;
    if (saving) return false;
    saving = true;
    refused = null;
    model.settle();
    const sent = model.changes;
    ctx.setStatus('saving');
    try {
      const r = await saveChanges(entry.collection, entry.id, sent, model.version);
      model.markSaved(sent, r.version);
      // saved from here too (Detach and save, Apply to every page), not only through the shell's Save
      ctx.setStatus('saved');
      ctx.banner.hide();
      ctx.changed();
      saved(sent);
      return true;
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409 && err.code !== 'synced')) refused = err instanceof Error ? err.message : String(err);
      if (err instanceof ApiError && err.status === 409 && err.code === 'synced') {
        ctx.setStatus('error', err.message);
        syncedRefused(err);
      } else if (err instanceof ApiError && err.status === 409) {
        ctx.setStatus('conflict');
        ctx.onConflict(err.version);
      } else {
        ctx.setStatus('error', err instanceof Error ? err.message : String(err));
        ctx.banner.show('error', err instanceof Error ? err.message : String(err));
      }
      return false;
    } finally {
      saving = false;
    }
  }

  /** A save refused because a synced copy was changed in place: say so, show it, and offer to detach it and save. */
  function syncedRefused(err: ApiError): void {
    const id = err.data?.id;
    const at = typeof id === 'string' ? copiesOf(model, id) : [];
    const actions: [string, () => void, string?][] = [];
    if (at.length) actions.push(['Show it', () => select(at[0]!, null)]);
    if (at.length)
      actions.push([
        'Detach and save',
        () => {
          for (const i of at) detach(model, i, true);
          void save().then((ok) => ok && toast('Detached and saved: it is this page’s own section now.', 'ok'));
        },
        'ms-btn ms-btn--sm ms-btn--primary',
      ]);
    ctx.banner.show('error', err.message, actions);
  }

  function reload(fresh: typeof entry): void {
    entry = fresh;
    model.setAccess(accessOf(fresh));
    model.load((fresh.data ?? {}) as Record<string, unknown>, fresh.version);
    ctx.banner.hide();
    ctx.changed();
    frame.reload();
  }

  // ⌘Z / ⇧⌘Z (and Ctrl+Y) outside the fields, which keep their own undo: the page's changes, one step each
  const onUndoKey = (e: KeyboardEvent) => {
    const z = e.key.toLowerCase() === 'z';
    if (!(e.metaKey || e.ctrlKey) || e.altKey || !(z || (e.key.toLowerCase() === 'y' && e.ctrlKey)) || e.defaultPrevented) return;
    if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable], dialog')) return;
    e.preventDefault();
    if (z && !e.shiftKey) model.undo();
    else model.redo();
  };
  document.addEventListener('keydown', onUndoKey);

  // the site's lock rules as the server has them now: the rows' pills follow
  const rulesRead = () => outline.draw();
  addEventListener('ms-lock-rules', rulesRead);

  // --- start
  ctx.setStatus('loading');
  outline.draw();
  drawPanel();
  getSchema(entry.collection)
    .then((s) => {
      if (destroyed) return;
      root = rootField(s, model.data);
      drawPanel();
    })
    .catch(() => {
      // keep the schema read from the entry
    });
  waitOn('open');
  void openFrame();

  return {
    save,
    dirty: () => model.dirty,
    undo: () => model.undo(),
    redo: () => model.redo(),
    reload,
    settings: pageSettings(model, () => model.savedData),
    drawSettings: (el, skip) => drawPageFields(el, fctx, model, skip),
    snapshot: () => ({ version: model.version, base: structuredClone(model.savedData), data: structuredClone(model.data) }),
    restore: (data) => {
      model.settle();
      model.changeMany(diffChanges(model.data, data));
    },
    onChange: (fn) => model.onChange(() => fn()),
    paramsChanged: () => {
      if (placeParams() === drawnFor) {
        fctx.ai!.follow();
        for (const s of syncs) s();
        return;
      }
      sideShown();
      outline.draw();
      drawPanel();
      const sel = selected();
      if (params().f) revealPath(params().f!);
      else if (sel !== null) revealSection(sel);
    },
    destroy: () => {
      destroyed = true;
      fctx.ai!.destroy();
      outline.destroy();
      offBox();
      topic?.destroy();
      setOpenPage('page', null);
      drop.destroy();
      document.removeEventListener('keydown', onUndoKey);
      removeEventListener('ms-lock-rules', rulesRead);
      window.clearTimeout(idleTimer);
      window.clearTimeout(freshTimer);
      window.clearTimeout(waitTimer);
      window.clearTimeout(pauseTimer);
      view.destroy();
      boxes.destroy();
      frame.destroy();
      wrap.remove();
      panel.removeEventListener('keydown', onPanelKey);
      showPanel(false);
      panel.replaceChildren();
    },
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
