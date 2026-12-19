// @markstage/astro/draft: a page's route shows the unsaved changes of the person editing it in Markstage's pages
// editor (docs/CONFIG.md "Panel changes on the page before a save"). One line in the route that draws the pages:
//
//   ---
//   import { draftOf } from '@markstage/astro/draft';
//   import { page as schema } from '../lib/schema/pages';      // the collection's own schema
//   const page = await draftOf(Astro.props.page, { schema });
//   ---
//
// It gives back the entry it was given, untouched, for every request but one: the editor's own drawing of that entry
// (draft-draw.mjs), in `astro dev` or the Markstage server's preview, where `data` is the unsaved data read through
// `schema`. A build has none of this: Vite makes `import.meta.env.DEV` false there and drops the branch with its
// import, so what is left is `return entry`.
//
// The site asks for it by name, in one place, on purpose. Markstage could have swapped the data inside getCollection()
// and needed no line at all, but a site often keeps what it reads for later requests (`cached = entry.data`), and one
// person's unsaved words would then stay in that memory and be drawn for the next person.

/** The entry to draw: `entry`, or the same entry holding the unsaved data of the request that is being drawn. */
export async function draftOf(entry, options = {}) {
  if (import.meta.env.DEV) {
    const { readDraft } = await import('./draft-read.mjs');
    return readDraft(entry, options);
  }
  return entry;
}
