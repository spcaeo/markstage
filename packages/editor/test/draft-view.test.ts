// When the page is drawn with unsaved changes (src/pages/draft-view.ts, issue #35): after a pause, never for typing,
// never under the writer's hands, the newest only, and quiet whenever it cannot be done.
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, diffChanges, PageModel } from '../src/pages/model.ts';
import type { Drawn } from '../src/pages/draft-view.ts';
import type { Change } from '../src/pages/types.ts';

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.') && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { DraftView } = await import('../src/pages/draft-view.ts');

const page = () => ({ title: 'T', sections: [{ discriminant: 'hero', value: { heading: 'A', tone: 'light' } }, { discriminant: 'cards', value: { heading: 'B' } }] });
const tone = (value: string): Change => ({ op: 'set', path: 'sections.0.value.tone', value });
const heading = (value: string): Change => ({ op: 'set', path: 'sections.0.value.heading', value });
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** The view with a clock moved by hand, a server whose answers are given by hand, and a page that takes them. */
function setup({ auto = true, data = page() as Record<string, unknown> } = {}) {
  const model = new PageModel(data, 'v1');
  let now = 0;
  let jobs: { at: number; fn: () => void; id: number }[] = [];
  let n = 0;
  const asked: { changes: Change[]; version: string; signal: AbortSignal; answer: (r: Drawn) => void; fail: (e: object) => void }[] = [];
  const posted: { id: number; html: string; base?: string }[] = [];
  const typed = new Map<string, string>();
  const s = { typing: false, broken: 0, stopped: 0, data: [] as object[], box: null as { left: () => boolean } | null, shown: 0, server: (c: Change[]): Drawn => ({ used: true, html: JSON.stringify(c) }) };
  const view = new DraftView({
    data: () => model.data,
    saved: () => model.savedData,
    changes: () => model.changes,
    version: () => model.version,
    diff: diffChanges,
    apply,
    inPlace: (ch) => ch.op === 'set' && (ch.path.endsWith('.heading') || typed.get(ch.path) === ch.value),
    typing: () => s.typing,
    box: () => s.box,
    draw: (changes, version, signal) =>
      new Promise((answer, fail) => {
        asked.push({ changes, version, signal, answer, fail });
        if (auto) answer(s.server(changes));
      }),
    post: (m) => void posted.push(m),
    shown: (_fields, data) => {
      s.shown++;
      s.data.push(structuredClone(data));
      typed.clear();
    },
    broken: () => void s.broken++,
    stopped: () => void s.stopped++,
    timers: { set: (fn, ms) => (jobs.push({ at: now + ms, fn, id: ++n }), n), clear: (id) => void (jobs = jobs.filter((j) => j.id !== id)) },
  });
  model.onChange(() => view.changed());
  const wait = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      await tick();
      const next = jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      jobs = jobs.filter((j) => j !== next);
      now = next.at;
      next.fn();
    }
    now = end;
    await tick();
  };
  const took = (over = {}) => view.drawn({ id: posted.at(-1)!.id, ok: true, fields: [], ...over });
  return { model, view, asked, posted, s, wait, took, typed };
}

test('a change in the panel: after a pause the page as saved and the page as it would be are drawn and handed over', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(300);
  assert.equal(t.asked.length, 0, 'not before the pause is over');
  await t.wait(200);
  assert.deepEqual(t.asked.map((a) => a.changes), [[], [tone('dark')]]);
  assert.deepEqual(t.posted.map((p) => [p.base, p.html]), [['[]', JSON.stringify([tone('dark')])]]);
  t.took();
  assert.equal(t.s.shown, 1);
  // from now on the page as saved is not asked for again
  t.model.change(tone('light'));
  await t.wait(1000);
  assert.equal(t.asked.length, 3);
  assert.equal(t.posted.at(-1)!.base, undefined);
});

test('several changes in a row are one drawing, of the last state', async () => {
  const t = setup();
  for (const v of ['a', 'b', 'c']) t.model.change(tone(v)), await t.wait(200);
  await t.wait(1000);
  assert.deepEqual(t.posted.map((p) => p.html), [JSON.stringify([tone('c')])]);
});

test('typing what the page shows in place asks for nothing', async () => {
  const t = setup();
  t.model.change(heading('Typed'));
  await t.wait(5000);
  assert.equal(t.asked.length, 0);
  assert.equal(t.view.coming, false);
});

test('Markdown typed on the page shows there; undone, redone and undone again, the page is drawn each time', async () => {
  const t = setup();
  const body = (value: string): Change => ({ op: 'set', path: 'sections.0.value.body', value });
  t.typed.set('sections.0.value.body', 'Typed');
  t.model.change(body('Typed'));
  await t.wait(5000);
  assert.equal(t.asked.length, 0, 'it is on the page as it was typed');
  t.model.undo();
  await t.wait(1000);
  assert.equal(t.posted.length, 1, 'the page shows "Typed" still: it is drawn again');
  assert.equal(t.posted[0]!.html, '[]');
  t.took();
  t.model.redo();
  await t.wait(1000);
  assert.equal(t.posted.at(-1)!.html, JSON.stringify([body('Typed')]));
  t.took();
  t.model.undo();
  await t.wait(1000);
  assert.equal(t.posted.length, 3);
  t.took();
  await t.wait(5000);
  assert.equal(t.posted.length, 3);
});

test('text the page shows as it is typed needs no drawing to be undone either', async () => {
  const t = setup();
  t.model.change(heading('Typed'));
  t.model.undo();
  await t.wait(5000);
  assert.equal(t.asked.length, 0);
});

test('typed while the page takes a drawing: the editor is told what the page shows, so it puts the newer words there', async () => {
  const t = setup();
  t.model.change(heading('One'));
  t.model.change(tone('dark'));
  await t.wait(500);
  t.model.change(heading('Two'));
  t.took();
  const shown = t.s.data[0] as { sections: { value: { heading: string; tone: string } }[] };
  assert.deepEqual([shown.sections[0]!.value.heading, shown.sections[0]!.value.tone], ['One', 'dark']);
  await t.wait(5000);
  assert.equal(t.posted.length, 1, 'the words themselves need no drawing');
});

test('the page answers after it was given up on: it shows that drawing, and is told what its fields hold', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(500);
  const { id } = t.posted[0]!;
  await t.wait(11_000);
  assert.equal(t.s.shown, 0);
  t.view.drawn({ id, ok: true, fields: [] });
  assert.equal(t.s.shown, 1);
  t.model.change(tone('light'));
  await t.wait(1000);
  assert.equal(t.posted.length, 2, 'undone by hand: drawn');
  assert.equal(t.posted[1]!.base, undefined);
});

test('a swap that broke half-way: the page is loaded again as it is saved, and nothing more is drawn on it', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(500);
  t.took({ ok: false, failed: true });
  assert.equal(t.s.broken, 1);
  t.view.ready(0);
  t.model.change(tone('blue'));
  await t.wait(5000);
  assert.equal(t.posted.length, 1);
});

test('overtaken by another window of the same person: asked once more in a while', async () => {
  const t = setup({ auto: false });
  t.model.change(tone('dark'));
  await t.wait(500);
  t.asked[0]!.fail({ status: 409, code: 'superseded' });
  await t.wait(3000);
  assert.equal(t.asked.length, 2);
});

test('undo and redo are drawn; undone back to the file, the page is drawn as saved', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(1000);
  t.took();
  t.model.undo();
  await t.wait(1000);
  assert.equal(t.posted.at(-1)!.html, '[]');
  t.took();
  t.model.redo();
  await t.wait(1000);
  assert.equal(t.posted.at(-1)!.html, JSON.stringify([tone('dark')]));
});

test('typed in a box the page does not show: drawn once the writer has left the box', async () => {
  const t = setup();
  let left = false;
  t.s.box = { left: () => left };
  t.model.change({ op: 'set', path: 'sections.0.value.alt', value: 'A picture' });
  t.s.box = null;
  await t.wait(5000);
  assert.equal(t.asked.length, 0);
  left = true;
  await t.wait(1000);
  assert.equal(t.posted.length, 1);
});

test('while the writer types on the page nothing is asked for or swapped in; after it, it is', async () => {
  const t = setup({ auto: false });
  t.s.typing = true;
  t.model.change(tone('dark'));
  await t.wait(3000);
  assert.equal(t.asked.length, 0);
  t.s.typing = false;
  await t.wait(500);
  t.asked[0]!.answer({ used: true, html: 'base' });
  await tick();
  // the answer comes after the writer began to type again: it waits
  t.s.typing = true;
  t.asked[1]!.answer({ used: true, html: 'new' });
  await t.wait(1000);
  assert.equal(t.posted.length, 0);
});

test('a late answer never covers a newer one', async () => {
  const t = setup({ auto: false });
  t.model.change(tone('dark'));
  await t.wait(500);
  t.asked[0]!.answer({ used: true, html: 'base' });
  await tick();
  t.model.change(tone('blue'));
  assert.equal(t.asked[1]!.signal.aborted, true, 'the older one is given up');
  t.asked[1]!.answer({ used: true, html: 'dark' });
  await t.wait(500);
  assert.equal(t.posted.length, 0);
  assert.deepEqual(t.asked[2]!.changes, [tone('blue')], 'the page as saved is not asked for twice');
  t.asked[2]!.answer({ used: true, html: 'blue' });
  await tick();
  assert.deepEqual(t.posted.map((p) => [p.base, p.html]), [['base', 'blue']]);
  // an answer of the page to an older drawing changes nothing
  t.view.drawn({ id: -1, ok: true, fields: [] });
  assert.equal(t.s.shown, 0);
});

test('a site that does not draw unsaved changes, or a server without this, is asked once', async () => {
  for (const no of ['unused', 'no-route', 'no-preview'] as const) {
    const t = setup({ auto: false });
    t.model.change(tone('dark'));
    await t.wait(500);
    if (no === 'unused') t.asked[0]!.answer({ used: false });
    else t.asked[0]!.fail(no === 'no-route' ? { status: 404 } : { status: 409, code: 'no-preview' });
    await tick();
    t.model.change(tone('blue'));
    await t.wait(5000);
    assert.equal(t.asked.length, 1, no);
    assert.equal(t.view.coming, false);
  }
});

test('refused, failed, or too slow: the page stays, and the next change is tried', async () => {
  for (const status of [422, 423, 409, 503, 504, 0]) {
    const t = setup({ auto: false });
    t.model.change(tone('dark'));
    await t.wait(500);
    t.asked[0]!.fail({ status });
    await t.wait(60_000);
    assert.equal(t.asked.length, 1, `${status}: not tried over and over`);
    t.model.change(tone('blue'));
    await t.wait(500);
    assert.equal(t.asked.length, 2, `${status}: the next change is`);
  }
  // no answer at all: given up after its time
  const t = setup({ auto: false });
  t.model.change(tone('dark'));
  await t.wait(31_000);
  assert.equal(t.asked[0]!.signal.aborted, true);
});

test('busy: the server is asked once more in a while, the page when the writer is done', async () => {
  const t = setup({ auto: false });
  t.model.change(tone('dark'));
  await t.wait(500);
  t.asked[0]!.fail({ status: 429 });
  await t.wait(3000);
  assert.equal(t.asked.length, 2);
  t.asked[1]!.answer({ used: true, html: 'base' });
  await tick();
  t.asked[2]!.answer({ used: true, html: 'dark' });
  await tick();
  t.took({ ok: false, busy: true });
  await t.wait(500);
  assert.equal(t.asked.length, 4);
});

test('sections moved: out of step until the page is drawn with them, in step after, also once they are saved', async () => {
  const t = setup();
  t.model.change({ op: 'move', path: 'sections', from: 0, to: 1 });
  assert.equal(t.view.outOfStep, true);
  await t.wait(500);
  assert.equal(t.view.outOfStep, true, 'the page has not answered yet');
  t.took();
  assert.equal(t.view.outOfStep, false);
  t.model.change({ op: 'set', path: 'sections.1.value.heading', value: 'Typed after' });
  assert.equal(t.view.outOfStep, false, 'typing goes on');
  const sent = t.model.changes;
  t.model.markSaved(sent, 'v2');
  t.view.saved(sent);
  assert.equal(t.view.outOfStep, false, 'the page shows them where they are');
  // a move saved before it was drawn
  t.model.change({ op: 'move', path: 'sections', from: 0, to: 1 });
  const next = t.model.changes;
  t.model.markSaved(next, 'v3');
  t.view.saved(next);
  assert.equal(t.view.outOfStep, true);
  assert.deepEqual(t.view.places, [1, 0]);
});

const three = () => ({ sections: ['a', 'b', 'c'].map((heading) => ({ discriminant: 'text', value: { heading } })) });
const put = (heading: string) => ({ discriminant: 'text', value: { heading } });

test('which section of the page is which, whatever was put in, moved and taken out since', async () => {
  const t = setup({ data: three() });
  const now = () => (t.model.data.sections as { value: { heading: string } }[]).map((s) => s.value.heading);
  const is = (places: (number | null)[]) => {
    assert.deepEqual(t.view.places, places);
    // said by what the sections hold too
    const page = (t.view.shows.sections as { value: { heading: string } }[]).map((s) => s.value.heading);
    places.forEach((j, i) => j !== null && assert.equal(now()[j], page[i]));
    assert.equal(t.view.outOfStep, places.some((j, i) => i !== j) || places.length !== now().length);
  };
  is([0, 1, 2]);
  t.model.change({ op: 'remove', path: 'sections.0' });
  is([null, 0, 1]);
  assert.equal(t.view.placer()('sections.1.value.heading'), 'sections.0.value.heading');
  assert.equal(t.view.placer()('sections.0.value.heading'), null);
  assert.equal(t.view.placer()('title'), 'title');
  t.model.change({ op: 'insert', path: 'sections', index: 0, value: put('new') });
  is([null, 1, 2]);
  t.model.change({ op: 'move', path: 'sections', from: 2, to: 0 });
  is([null, 2, 0]);
  t.model.change({ op: 'duplicate', path: 'sections', index: 0 });
  is([null, 3, 0]);
  await t.wait(500);
  t.took();
  is([0, 1, 2, 3]);
  // one step back: the copy the page has is nobody's
  t.model.undo();
  is([0, null, 1, 2]);
  t.model.redo();
  is([0, 1, 2, 3]);
  // saved, and more after it
  const sent = t.model.changes;
  t.model.markSaved(sent, 'v2');
  t.view.saved(sent);
  is([0, 1, 2, 3]);
  t.model.change({ op: 'remove', path: 'sections.3' });
  is([0, 1, 2, null]);
  t.model.undo();
  is([0, 1, 2, 3]);
  // back past the save
  t.model.undo();
  is([0, null, 1, 2]);
});

test('moved there and back, the page is in step again: nothing is left to wait for', async () => {
  const t = setup({ data: three(), auto: false });
  t.model.change({ op: 'move', path: 'sections', from: 0, to: 2 });
  assert.equal(t.view.coming, true);
  t.model.change({ op: 'move', path: 'sections', from: 2, to: 0 });
  assert.equal(t.view.outOfStep, false);
  assert.equal(t.view.coming, false);
  await t.wait(5000);
  assert.equal(t.asked.length, 0);
});

test('another kind of section where the page has this one (undone after a save): it is not taken for it', () => {
  const t = setup();
  t.model.change({ op: 'move', path: 'sections', from: 0, to: 1 });
  const sent = t.model.changes;
  t.model.markSaved(sent, 'v2');
  t.view.saved(sent);
  t.view.ready(0);
  assert.equal(t.view.outOfStep, false);
  t.model.undo();
  assert.equal(t.view.outOfStep, true);
  assert.equal(t.view.placer()('sections.0.value.heading'), null);
});

test('typed on the page while its sections stand elsewhere: kept in the right section, and known to be on the page', () => {
  const t = setup({ data: three() });
  t.model.change({ op: 'remove', path: 'sections.0' });
  t.view.showing('sections.2.value.heading', 'typed');
  t.model.change({ op: 'set', path: t.view.placer()('sections.2.value.heading')!, value: 'typed' });
  assert.deepEqual((t.model.data.sections as unknown[]).map((s) => (s as { value: { heading: string } }).value.heading), ['b', 'typed']);
  assert.equal((t.view.shows.sections as { value: { heading: string } }[])[2]!.value.heading, 'typed');
});

test('no drawing is coming: said each time, whatever the reason, so the page is not left waiting', async () => {
  const cut: Change = { op: 'remove', path: 'sections.0' };
  // refused, offline, not here, not asked for by the site, no answer at all
  for (const how of [422, 503, 0, 404, 'unused', 'silent'] as const) {
    const t = setup({ auto: false });
    t.model.change(cut);
    assert.deepEqual([t.view.coming, t.s.stopped], [true, 0]);
    await t.wait(500);
    assert.deepEqual([t.view.coming, t.s.stopped], [true, 0], `${how}: on its way`);
    if (how === 'unused') t.asked[0]!.answer({ used: false });
    else if (typeof how === 'number') t.asked[0]!.fail({ status: how });
    else t.asked[0]!.signal.addEventListener('abort', () => t.asked[0]!.fail({ name: 'AbortError' }));
    await t.wait(how === 'silent' ? 31_000 : 10);
    assert.deepEqual([t.view.coming, t.s.stopped], [false, 1], `${how}`);
    assert.equal(t.view.outOfStep, true);
  }
  // the page could not take it, or said nothing
  for (const over of [{ ok: false }, null]) {
    const t = setup();
    t.model.change(cut);
    await t.wait(500);
    if (over) t.took(over);
    else await t.wait(11_000);
    assert.deepEqual([t.view.coming, t.s.stopped], [false, 1]);
  }
  // busy is not over: it is asked again
  const t = setup({ auto: false });
  t.model.change(cut);
  await t.wait(500);
  t.asked[0]!.fail({ status: 429 });
  await tick();
  assert.deepEqual([t.view.coming, t.s.stopped], [true, 0]);
});

test('a new page in the frame starts over: what is not saved is drawn on it again', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(1000);
  t.took();
  t.view.ready(t.posted.at(-1)!.id);
  await t.wait(1000);
  assert.equal(t.posted.length, 1, 'the same page saying hello again');
  t.view.ready(0);
  await t.wait(1000);
  assert.equal(t.posted.length, 2);
  assert.equal(t.posted[1]!.base, '[]');
});

test('a change while the page takes a drawing: what it shows is known once it answers, then the newest is drawn', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  await t.wait(500);
  assert.equal(t.posted.length, 1);
  // undone before the page has answered: the page shows dark in a moment, so it must be drawn back
  t.model.undo();
  await t.wait(100);
  t.took();
  await t.wait(1000);
  assert.equal(t.posted.length, 2);
  assert.equal(t.posted[1]!.html, '[]');
  t.took();
  await t.wait(1000);
  assert.equal(t.posted.length, 2);
});

test('after destroy nothing is asked for', async () => {
  const t = setup();
  t.model.change(tone('dark'));
  t.view.destroy();
  t.model.change(tone('blue'));
  await t.wait(5000);
  assert.equal(t.asked.length, 0);
});
