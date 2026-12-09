// "Details" of a JSON entry: the top-level fields its collection declares (config: a JSON collection's `settings` name
// fields of the types text, textarea, image, switch and select, core site-config.mjs pageFieldOf; docs/CONFIG.md "Fields of a JSON
// entry"), such as an author's name, bio and photo. Drawn in the pages editor's panel (?ps=details) by the Post
// settings' own field drawers over the page model (sharing.ts sharingCtx), so a change is a pending change like any
// other: ⌘S saves it, ⌘Z takes it back, and the file changes only at that key. The page's marks for them
// (data-ms-field="name") are taken by frame-fields.ts; text is typed where it stands, a picture opens its field here.
import { drawField, type FieldCtx } from '../settings/fields';
import type { SettingField } from '../runtime';

/** The URL's `ps` while the Details panel is open. */
export const DETAILS = 'details';

/** Draws the declared fields into `el`, each marked with its key (data-path); returns what keeps them in step. */
export function drawDetails(el: HTMLElement, fields: readonly Extract<SettingField, { key: string }>[], ctx: FieldCtx): { syncs: (() => void)[]; focus: () => void } {
  const syncs: (() => void)[] = [];
  let first: (() => void) | null = null;
  for (const f of fields) {
    // a text field's limit is its own (core pageFieldOf: its max, or the Authors screen's), shown as a count, never cut
    const d = drawField(f.type === 'text' || f.type === 'textarea' ? { ...f, limit: f.max } : f, ctx);
    if (!d) continue;
    d.el.dataset.path = f.key;
    el.append(d.el);
    syncs.push(d.sync);
    first ??= d.focus;
  }
  return { syncs, focus: () => first?.() };
}
