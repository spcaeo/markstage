// The picture on a share card (a link pasted in a chat or a social post): the page's own, else the site's default.
// Pictures live under src/assets/uploads/; the default is made from src/assets/uploads/site/share-default.svg.
import { getImage } from 'astro:assets';
import { absolute } from './urls.mjs';

const DEFAULT_SHARE = 'site/share-default.png';
const files = import.meta.glob<{ default: ImageMetadata }>('../../assets/uploads/**/*.{png,jpg,jpeg,webp}', { eager: true });

export interface ShareImage {
  url: string;
  width: number;
  height: number;
  type: string;
}

/** A picture ready for a share card: at most 1200 px wide, as a full address. A name that is not a picture gives the default. */
export async function shareImage(src?: string): Promise<ShareImage> {
  const meta = (src && files[`../../assets/uploads/${src}`]?.default) || files[`../../assets/uploads/${DEFAULT_SHARE}`]?.default;
  if (!meta) throw new Error(`The default share picture src/assets/uploads/${DEFAULT_SHARE} is missing`);
  // a picture that is small enough already is used as it is, so it is not encoded twice
  if (meta.width <= 1200 && meta.format !== 'avif') return { url: absolute(meta.src), width: meta.width, height: meta.height, type: `image/${meta.format === 'jpg' ? 'jpeg' : meta.format}` };
  const width = 1200;
  const img = await getImage({ src: meta, width, format: meta.format === 'png' ? 'png' : 'jpg' });
  const w = Number(img.attributes.width ?? width);
  const h = Number(img.attributes.height ?? Math.round((width * meta.height) / meta.width));
  return { url: absolute(img.src), width: w, height: h, type: img.options.format === 'png' ? 'image/png' : 'image/jpeg' };
}
