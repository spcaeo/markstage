// Types for img.mjs (which pictures of a page load early).
export interface PictureAttrs {
  loading: 'eager' | 'lazy';
  fetchpriority?: 'high';
  decoding: 'async';
}
/** The next place on a page (0 for the first picture); each page, the request object, counts on its own. */
export declare function pictureIndex(page: object | null | undefined): number;
/** The loading attributes of one picture from its place, how many are eager and its own `priority`. */
export declare function loadingFor(i: { index: number; eager?: number; priority?: boolean }): PictureAttrs;
/** The loading attributes of the next picture on a page (`page` is Astro.request); call it before any await. */
export declare function pictureAttrs(page: object, own?: { priority?: boolean }): Promise<PictureAttrs>;
