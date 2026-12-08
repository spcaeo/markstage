// Pictures for the converter used on its own (@markstage/server/convert, docs/IMPORT.md "Pictures in the converter"):
// the same handling the server's import gives them, for a site that converts its old HTML with a script.
//   - Off by default: a picture keeps its address. With `download: true` each picture of the old site is fetched through
//     the server's SSRF guard (library/fetch.mjs: public addresses only, the usual ports, a size and time limit; no new
//     fetch code), its kind told from its bytes (media/sniff.mjs; an SVG cleaned by media/svg.mjs, as an upload), and
//     written under the site's media folder: in this month's folder, or with `keepPaths` in the old upload folder
//     (2024/05), as `media: {keepPaths: true}` does in the server's import.
//   - Same bytes, one file: a picture whose bytes are already in the media folder (an earlier run, another address) is
//     not written again; the text points at the file that is there.
//   - Width and height: from the file when it was brought in, else from the old <img>'s width and height attributes.
// Only pictures on the site's own hosts are fetched (the host of `base`, with and without www, and `hosts`); the rest keep
// their address and are noted. A picture that cannot be fetched or is not a picture keeps its address and is noted.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from '../../library/fetch.mjs';
import { dimensions, sniff, TYPES } from '../../media/sniff.mjs';
import { cleanSvg } from '../../media/svg.mjs';
import { keptFolder } from '../site/plan.mjs';

export const PICTURE_LIMITS = Object.freeze({ pictures: 500, maxBytes: 10 * 1024 * 1024, timeoutMs: 15_000, indexFiles: 50_000 });
const IMAGE_ACCEPT = 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.1';
const RASTER = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const SIDE = /^\d{1,5}$/;

/** A picture's width and height from its <img> attributes, when both are whole numbers (1 to 20,000). */
export function attrSize(img) {
  const w = String(img?.attrs?.width ?? '').trim();
  const h = String(img?.attrs?.height ?? '').trim();
  if (!SIDE.test(w) || !SIDE.test(h)) return null;
  const width = Number(w);
  const height = Number(h);
  return width >= 1 && height >= 1 && width <= 20_000 && height <= 20_000 ? { width, height } : null;
}

/** A file name stem from an address: the last part of its path, letters, digits and - only. */
function stemOf(url) {
  let last = 'image';
  try {
    last = decodeURIComponent(path.posix.basename(new URL(url).pathname)) || 'image';
  } catch {
    // an address that cannot be read is named "image"
  }
  const stem = last
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return stem || 'image';
}

const bareHost = (h) => h.toLowerCase().replace(/^www\./, '');

/**
 * The store of one conversion run (several texts may share it, so the same picture is fetched once):
 * {prepare(urls, note), src(url), size(url, img), list()}. Options: `dir` (the media folder, made if missing),
 * `publicPath` (the address the site serves that folder at, "/media"; default "/" + the folder's name), `base` (the old
 * site's address), `hosts` (more hosts whose pictures are fetched, or "*" for any public one), `keepPaths`, `maxBytes`,
 * `timeoutMs`, `svg` (false refuses SVG), `outbound` (the fetch guard's options; tests), `now` (the time for the month
 * folder), `fetch` (tests).
 */
export function pictureStore({ dir, publicPath = null, base = null, hosts = [], keepPaths = false, maxBytes = PICTURE_LIMITS.maxBytes, timeoutMs = PICTURE_LIMITS.timeoutMs, svg = true, outbound = {}, now = () => new Date(), fetch = safeFetch } = {}) {
  if (typeof dir !== 'string' || !dir.trim()) throw new Error('media.dir: the folder the pictures go in (the site’s media folder).');
  const root = path.resolve(dir);
  const pub = (publicPath ?? `/${path.basename(root)}`).replace(/\/+$/, '');
  if (!/^(\/[^\s?#]*)?$/.test(pub) && !/^https?:\/\/[^\s]+$/.test(pub)) throw new Error('media.publicPath: the address the site serves the media folder at, such as "/media".');
  const anyHost = hosts === '*';
  const own = new Set([...(anyHost ? [] : hosts), ...(base ? [new URL(base).hostname] : [])].map(bareHost));
  const done = new Map(); // url -> {src, width?, height?, reused, file} | {problem}
  let index = null; // size -> [{abs, hash?}]

  /** The files already in the folder, by size (hashed only when a new picture has the same size). */
  function indexFolder() {
    index = new Map();
    if (!fs.existsSync(root)) return;
    let n = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name.startsWith('.') || n >= PICTURE_LIMITS.indexFiles) continue;
        const abs = path.join(d, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile()) {
          n++;
          const size = fs.statSync(abs).size;
          if (!index.has(size)) index.set(size, []);
          index.get(size).push({ abs });
        }
      }
    };
    walk(root);
  }

  function sameIn(buf) {
    const list = index.get(buf.length);
    if (!list) return null;
    const h = sha(buf);
    for (const f of list) {
      f.hash ??= sha(fs.readFileSync(f.abs));
      if (f.hash === h) return f.abs;
    }
    return null;
  }

  const publicOf = (abs) => `${pub}/${path.relative(root, abs).split(path.sep).map(encodeURIComponent).join('/')}`;

  /** Write the bytes as a new file: {abs} (a free name in the folder). */
  function write(buf, url, ext) {
    const t = now();
    const sub = (keepPaths && keptFolder(url)) || `${t.getUTCFullYear()}/${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
    const folder = path.join(root, ...sub.split('/'));
    fs.mkdirSync(folder, { recursive: true });
    // the folder must stay inside the media folder (a link in it pointing elsewhere is refused)
    const real = fs.realpathSync(folder);
    const realRoot = fs.realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('the media folder points outside itself');
    const stem = stemOf(url);
    let file = `${stem}.${ext}`;
    for (let n = 2; fs.existsSync(path.join(folder, file)); n++) file = `${stem}-${n}.${ext}`;
    const abs = path.join(folder, file);
    fs.writeFileSync(abs, buf, { flag: 'wx' });
    if (!index.has(buf.length)) index.set(buf.length, []);
    index.get(buf.length).push({ abs, hash: sha(buf) });
    return abs;
  }

  /** The bytes made ready to keep: {buf, ext, width?, height?} or {problem}. */
  function ready(raw) {
    const found = sniff(raw);
    if (found.svg) {
      if (!svg) return { problem: 'it is an SVG, which this run does not take (media.svg is false)' };
      try {
        const clean = cleanSvg(raw);
        return { buf: clean.buffer, ext: 'svg', width: clean.width, height: clean.height };
      } catch (e) {
        return { problem: `it is an SVG that cannot be taken (${e.message})` };
      }
    }
    if (found.heic) return { problem: 'it is an iPhone photo (HEIC); bring it in through the server, which turns it into a JPEG' };
    if (!found.type || !RASTER.has(found.type)) return { problem: 'it is not a picture (JPEG, PNG, GIF, WebP, AVIF or SVG)' };
    return { buf: raw, ext: TYPES[found.type].ext, ...dimensions(raw, found.type) };
  }

  const mine = (url) => {
    try {
      const u = new URL(url);
      return (u.protocol === 'https:' || u.protocol === 'http:') && (anyHost || own.has(bareHost(u.hostname)));
    } catch {
      return false;
    }
  };

  /** Fetch and keep every picture of `urls` not seen yet, one after another. `note(text)` says what went wrong. */
  async function prepare(urls, note = () => {}) {
    if (!index) indexFolder();
    const fresh = [...new Set(urls)].filter((u) => !done.has(u));
    let left = PICTURE_LIMITS.pictures - [...done.values()].filter((d) => !d.skipped).length;
    for (const url of fresh) {
      if (!mine(url)) {
        done.set(url, { skipped: true });
        note(`A picture from ${new URL(url).hostname} was kept as a link to that site (only the site’s own pictures are brought in; add the host to media.hosts to bring it in).`);
        continue;
      }
      if (left-- <= 0) {
        done.set(url, { problem: 'too many' });
        note(`A picture was kept as a link: one run brings in at most ${PICTURE_LIMITS.pictures} pictures (${url.slice(0, 200)}).`);
        continue;
      }
      try {
        const r = await fetch(url, { maxBytes, timeoutMs, accept: IMAGE_ACCEPT, outbound });
        if (r.status < 200 || r.status >= 300) throw new Error(`${new URL(r.url).host} answered ${r.status}`);
        const got = ready(r.body);
        if (got.problem) {
          done.set(url, { problem: got.problem });
          note(`A picture was kept as a link because ${got.problem}: ${url.slice(0, 200)}`);
          continue;
        }
        const same = sameIn(got.buf);
        const abs = same ?? write(got.buf, url, got.ext);
        const wh = got.width && got.height ? { width: got.width, height: got.height } : {};
        done.set(url, { src: publicOf(abs), file: abs, reused: Boolean(same), ...wh });
      } catch (e) {
        done.set(url, { problem: e.message });
        note(`A picture could not be brought in and was kept as a link (${e.message}): ${url.slice(0, 200)}`);
      }
    }
  }

  return {
    prepare,
    /** The address a picture is written with: its file's, or its own when it was not brought in. */
    src: (url) => done.get(url)?.src ?? url,
    /** {width, height}: the file's, else the old <img>'s attributes, else null. */
    size: (url, img) => {
      const d = done.get(url);
      return d?.width && d?.height ? { width: d.width, height: d.height } : attrSize(img);
    },
    /** What was done with each picture: [{url, src, width?, height?, reused, file} | {url, problem}]. */
    list: () => [...done].filter(([, d]) => !d.skipped).map(([url, d]) => ({ url, ...d })),
  };
}
