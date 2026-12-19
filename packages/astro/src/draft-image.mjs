// The picture a draft names where the schema uses Astro's image() (draft-read.mjs). What stands there is what the
// editor sent, so it is never handed to import(): that runs a module, and `?raw` returns a file's text. The file is
// found here: next to the entry, or as Vite finds an import (an alias such as "~/assets/a.png", "/src/assets/a.png"),
// which only says where a file is and runs nothing of it. Either way it must be a picture of this site, and only its
// size and kind are read (Astro's own emitImageMetadata).
import fs from 'node:fs';
import path from 'node:path';

/** Astro's own list (astro/dist/assets/consts.js VALID_INPUT_FORMATS). */
const FORMATS = new Set(['jpeg', 'jpg', 'png', 'apng', 'tiff', 'webp', 'gif', 'svg', 'avif']);
/** control characters, a query, a fragment, a backslash, an encoded character, a scheme ("data:", "file:", "node:") */
const ODD = /[\0-\x1f\x7f?#\\]|%[0-9a-f]{2}|^[a-z][a-z0-9+.-]*:/i;

const isPicture = (name) => FORMATS.has(path.extname(name).slice(1).toLowerCase());

/** The file `src` names from the entry's file `entryFile`, in the site at `root`, when it is one of its pictures; else null. */
export function imageFile(src, entryFile, root) {
  return src && entryFile && !ODD.test(src) ? sitePicture(path.resolve(path.dirname(entryFile), src), root) : null;
}

/**
 * The same for a name an import in the site could have: `resolve(name, importer)` finds the file (Vite's own). Names
 * that are no picture are not asked about, and what comes back is checked as any other file. A "#" may start an alias.
 */
export async function importedImage(src, entryFile, root, resolve) {
  if (!src || src.length > 1000 || !entryFile || !resolve || ODD.test(src.replace(/^#/, '')) || !isPicture(src)) return null;
  const file = await Promise.resolve(resolve(src, entryFile)).catch(() => null);
  return typeof file === 'string' && path.isAbsolute(file) ? sitePicture(path.normalize(file), root) : null;
}

/**
 * `file` (a full path) as a file of the site at `root`; null for anything but a picture file whose real place (links
 * followed) is in the site and not in node_modules, a hidden folder or a hidden file.
 */
function sitePicture(file, root) {
  let real;
  let rel;
  try {
    // native: the name as it is on the disk, also where the disk ignores case
    real = fs.realpathSync.native(file);
    rel = path.relative(fs.realpathSync.native(root), real);
    if (!fs.statSync(real).isFile()) return null;
  } catch {
    return null;
  }
  if (!rel || path.isAbsolute(rel)) return null;
  // ".." (outside the site) starts with a dot too
  if (rel.split(path.sep).some((part) => part.startsWith('.') || part.toLowerCase() === 'node_modules')) return null;
  return isPicture(real) ? path.join(root, rel) : null;
}

/** A picture on another site, by its address: Astro keeps that as it is written. ("/a.png" is a file of this one to it.) */
export const isRemote = (src) => /^(?:https?:)?\/\//i.test(src) && !/[\0-\x1f\x7f\\]/.test(src);

/** Is this what Astro says of a picture ({src, width, height, format})? */
export const isImage = (m) => !!m && typeof m.src === 'string' && m.src !== '' && [m.width, m.height].every((n) => typeof n === 'number' && n > 0) && FORMATS.has(m.format);

/**
 * The pictures the saved entry holds, by their address, as Astro made them. One the draft leaves alone is given back as
 * it was: an SVG is then still the component a page may draw its markup with. A new SVG is a picture only (its
 * address and size), so no markup of a file the editor names gets into the page before a save.
 */
export function savedImages(data) {
  const out = new Map();
  const seen = new Set();
  const look = (v) => {
    if (v === null || (typeof v !== 'object' && typeof v !== 'function') || seen.has(v)) return;
    seen.add(v);
    if (isImage(v)) out.set(v.src, v);
    else if (typeof v === 'object') Object.values(v).forEach(look);
  };
  look(data);
  return out;
}

/**
 * The same pictures by the name the entry's file gives them (`raw`: its data as written), so one the draft leaves alone
 * is shown as it is saved, wherever it stands. A name is taken only where the picture there is that file: the file may
 * be newer than what Astro has read of it.
 */
export function namedImages(raw, data) {
  const out = new Map();
  const look = (name, v) => {
    if (typeof name === 'string') {
      if (isImage(v) && fileOf(v.src) === fileOf(name)) out.set(name, v);
    } else if (name && typeof name === 'object' && v && typeof v === 'object') for (const k of Object.keys(name)) look(name[k], v[k]);
  };
  look(raw, data);
  return out;
}
const fileOf = (src) => {
  const last = src.split(/[?#]/)[0].split('/').pop();
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/** What stands for a picture that cannot be read: a grey box, so the rest of the page is drawn. */
export const NO_PICTURE = {
  meta: { src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><path fill="#d8d8de" d="M0 0h160v90H0z"/></svg>')}`, width: 160, height: 90, format: 'svg' },
  attributes: { width: '160', height: '90', viewBox: '0 0 160 90' },
  children: '<path fill="#d8d8de" d="M0 0h160v90H0z"/>',
  styles: [],
};
