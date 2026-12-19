// The draft of the page being drawn now: an AsyncLocalStorage, so it is there for the code of one request and for
// nobody else's, and is gone when that request ends. Nothing keeps it: no file, no database, no map of drafts.
// On globalThis, because the dev server's own code (draft-draw.mjs, loaded by Node) and the site's pages
// (draft-read.mjs, loaded by Vite) hold two copies of this module.
import { AsyncLocalStorage } from 'node:async_hooks';

const KEY = Symbol.for('markstage.draft');

/**
 * A draft: {collection, id, data, root, resolve, used, problem}. `data`: the entry's unsaved data as its file would hold it;
 * `root`: the site's folder; `resolve(name, importer)`: the file a name stands for in it, or null (draft-draw.mjs);
 * `used` is set when the page's route asked for it (draftOf); `problem`: why it could not be drawn.
 */
export const draftStorage = () => (globalThis[KEY] ??= new AsyncLocalStorage());
export const currentDraft = () => globalThis[KEY]?.getStore() ?? null;
