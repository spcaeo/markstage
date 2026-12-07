// Content refers to a picture by its path under src/assets/uploads/ ("pages/hero.svg"). This maps that path to the
// imported picture, so Astro can make modern formats and sizes of it.
import type { ImageMetadata } from 'astro';
import path from 'node:path';
import sharp from 'sharp';

const files = import.meta.glob<ImageMetadata>('/src/assets/uploads/**/*.{png,jpg,jpeg,webp,gif,svg,avif}', { eager: true, import: 'default' });

const byPath = new Map<string, ImageMetadata>();
for (const [key, meta] of Object.entries(files)) byPath.set(key.replace(/^\/src\/assets\/uploads\//, ''), meta);

/** The key under uploads/ for any of the forms content may use ("/uploads/a.png", "assets/uploads/a.png"). */
export const uploadKey = (src: string): string =>
  decodeURI(src)
    .replace(/^.*?assets\/uploads\//, '')
    .replace(/^\/?uploads\//, '')
    .replace(/^\//, '');

export const resolveUpload = (src: string | undefined): ImageMetadata | undefined => (src ? byPath.get(uploadKey(src)) : undefined);

/** Vector and animated pictures are served as they are; everything else goes through the optimiser. */
export const isPassthrough = (meta: ImageMetadata): boolean => meta.format === 'svg' || meta.format === 'gif';

const cache = new Map<string, Promise<'jpg' | 'webp'>>();
/**
 * What a browser without AVIF or WebP loads inside a <picture>: a JPEG for an opaque picture, a WebP for one with
 * transparency (Astro's own default for a PNG is a heavy PNG). Build time only.
 */
export function fallbackFormat(src: string, format: string): Promise<'jpg' | 'webp'> {
  if (format === 'jpg' || format === 'jpeg') return Promise.resolve('jpg');
  const key = uploadKey(src);
  if (!cache.has(key))
    cache.set(
      key,
      sharp(path.join(process.cwd(), 'src/assets/uploads', key))
        .metadata()
        .then((m) => (m.hasAlpha ? 'webp' : 'jpg')),
    );
  return cache.get(key)!;
}
