// draftOf() in `astro dev` and the preview (draft.mjs): the unsaved data of the request being drawn, read through the
// collection's schema. Loaded by Vite with the site's pages, and only there.
import fs from 'node:fs';
import path from 'node:path';
import { createSvgComponent } from 'astro/assets/runtime';
import { emitImageMetadata } from 'astro/assets/utils/node';
import { z } from 'astro/zod';
import { imageFile, importedImage, isImage, isRemote, namedImages, NO_PICTURE, savedImages } from './draft-image.mjs';
import { currentDraft } from './draft-store.mjs';

/** The entry's data as its file has it, the pictures as names; null when it has no JSON file. */
const written = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * Astro's image() for a schema written as a function: the picture's file, as Astro finds and describes it. One that
 * cannot be read is a grey box (a component too, where the page draws an SVG's markup): the rest of the page is drawn,
 * and the box says nothing of which files there are.
 */
const imageOf = (entry, root, resolve) => {
  const file = entry.filePath ? path.resolve(root, entry.filePath) : null;
  const saved = savedImages(entry.data);
  const named = namedImages(file && written(file), entry.data);
  // a page may name one picture many times: it is read once
  const read = new Map();
  const describe = async (at) => {
    const found = await emitImageMetadata(at).catch(() => null);
    return isImage(found) ? (saved.get(found.src) ?? found) : null;
  };
  const find = async (src) => {
    if (named.has(src)) return named.get(src);
    if (isRemote(src)) return src;
    // "/src/a.png" is a full path here, and from the site's folder to an import
    const at = (src.startsWith('/') ? null : imageFile(src, file, root)) ?? (await importedImage(src, file, root, resolve));
    if (at && !read.has(at)) read.set(at, describe(at));
    return at && read.get(at);
  };
  return () => z.string().transform(async (src) => (await find(src)) ?? createSvgComponent(NO_PICTURE));
};

export async function readDraft(entry, { collection = entry?.collection, id = entry?.id, schema } = {}) {
  const draft = currentDraft();
  if (!draft || !entry || draft.collection !== collection || draft.id !== id) return entry;
  draft.used = true;
  // the time for this drawing is up (draft-draw.mjs): nothing of it is handed out any more
  if (draft.data === undefined) return entry;
  let data = structuredClone(draft.data);
  if (schema) {
    const s = typeof schema === 'function' ? schema({ image: imageOf(entry, draft.root ?? process.cwd(), draft.resolve) }) : schema;
    const r = await s.safeParseAsync(data);
    if (!r.success) {
      // not an error page: the editor is told, and the page on the screen stays as it is
      const at = r.error.issues[0];
      draft.problem = `${at?.path?.join('.') || 'The page'}: ${at?.message ?? 'not valid'}`;
      return entry;
    }
    data = r.data;
  }
  return { ...entry, data };
}
