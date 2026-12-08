// What a picture is, read from the file itself at build time: its width, height and type, for og:image:width, og:image:height,
// og:image:type and the structured data's ImageObject (docs/HEAD-KIT.md "Picture details"). A small reader with no
// dependency: PNG, JPEG, GIF, WebP, AVIF and SVG. Only a picture the build can find on disk is read: one under public/ (a
// site path such as /share.png) or in the media folder (a media path such as 2026/cover.jpg), never one on another site.
import fs from 'node:fs';
import path from 'node:path';

const u16 = (b, o) => b.readUInt16BE(o);
const u32 = (b, o) => b.readUInt32BE(o);

/** The width, height and type of a picture from its bytes: `{width, height, type}` (width and height are left out when unknown), or null when it is not a picture we read. */
export function imageInfoOfBytes(b) {
  if (!b || b.length < 12) return null;
  // PNG
  if (u32(b, 0) === 0x89504e47 && u32(b, 4) === 0x0d0a1a0a && b.length >= 24) return { width: u32(b, 16), height: u32(b, 20), type: 'image/png' };
  // GIF
  if (b.toString('latin1', 0, 4) === 'GIF8') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8), type: 'image/gif' };
  // JPEG: walk the segments to the first frame header
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) return { type: 'image/jpeg' };
      const marker = b[o + 1];
      if (marker === 0xff) {
        o += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        o += 2;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: u16(b, o + 7), height: u16(b, o + 5), type: 'image/jpeg' };
      o += 2 + u16(b, o + 2);
    }
    return { type: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP, then a VP8 (lossy), VP8L (lossless) or VP8X (extended) chunk
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.length >= 21) {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ' && b.length >= 30) return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, type: 'image/webp' };
    if (kind === 'VP8L' && b.length >= 25) {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, type: 'image/webp' };
    }
    if (kind === 'VP8X' && b.length >= 30) return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1, type: 'image/webp' };
    return { type: 'image/webp' };
  }
  // AVIF: an ISO box file whose brand is avif/avis; the picture's size is in its `ispe` box
  if (b.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('latin1', 8, 12))) {
    const at = b.indexOf('ispe', 0, 'latin1');
    return at > 0 && at + 16 <= b.length ? { width: u32(b, at + 8), height: u32(b, at + 12), type: 'image/avif' } : { type: 'image/avif' };
  }
  // SVG: the width and height of the root tag, else its viewBox
  const text = b.toString('utf8', 0, Math.min(b.length, 4096));
  const svg = /<svg\b([^>]*)>/i.exec(text);
  if (svg) {
    const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`, 'i').exec(svg[1])?.[1];
    let width = Number(attr('width'));
    let height = Number(attr('height'));
    if (!(width > 0 && height > 0)) {
      const vb = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svg[1]);
      [width, height] = vb ? [Number(vb[1]), Number(vb[2])] : [0, 0];
    }
    return width > 0 && height > 0 ? { width: Math.round(width), height: Math.round(height), type: 'image/svg+xml' } : { type: 'image/svg+xml' };
  }
  return null;
}

const cache = new Map();
/** The picture at `file`, read once per change of the file (null when it is not there or not a picture). */
export function imageInfoOfFile(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null;
    const key = `${stat.mtimeMs}:${stat.size}`;
    const hit = cache.get(file);
    if (hit?.key === key) return hit.info;
    const info = imageInfoOfBytes(fs.readFileSync(file));
    cache.set(file, { key, info });
    return info;
  } catch {
    return null;
  }
}

/**
 * The file a picture address is on disk, or null: a path on the site (`/share.png`) is under public/, a full address only
 * when it is on the site itself, and a media path (`2026/cover.jpg`) is in the media folder.
 */
export function imageFileOf(cfg, src) {
  const raw = String(src ?? '').trim();
  if (!raw) return null;
  let sitePath = null;
  let mediaPath = null;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (!cfg.siteUrl || u.origin !== new URL(cfg.siteUrl).origin) return null;
      sitePath = u.pathname;
    } catch {
      return null;
    }
  } else if (raw.startsWith('/')) sitePath = raw.split(/[?#]/)[0];
  else mediaPath = raw.split(/[?#]/)[0].replace(/^\.?\/+/, '');
  let rel;
  try {
    rel = decodeURIComponent(sitePath ?? mediaPath);
  } catch {
    return null;
  }
  const base = sitePath ? path.join(cfg.root, 'public') : path.join(cfg.root, cfg.media?.dir ?? 'src/assets/uploads');
  const file = path.resolve(base, `.${path.sep}${rel.replace(/^\/+/, '')}`);
  return file.startsWith(base + path.sep) ? file : null;
}

/** `{width, height, type}` of the picture at an address the build can find on disk (width and height only when the file says them), else null. */
export function imageInfoFor(cfg, src) {
  const file = imageFileOf(cfg, src);
  return file ? imageInfoOfFile(file) : null;
}
