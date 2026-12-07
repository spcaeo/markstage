// Pictures under src/assets/uploads/, looked up by the path content stores ("posts/cover-planning.svg").
const files = import.meta.glob<{ default: ImageMetadata }>('../../assets/uploads/**/*.{png,jpg,jpeg,webp,avif,gif,svg}', { eager: true });

/** The built address and size of an uploaded picture, or undefined when the file is missing. */
export function upload(src?: string): { src: string; width: number; height: number } | undefined {
  const meta = src ? files[`../../assets/uploads/${src}`]?.default : undefined;
  return meta ? { src: meta.src, width: meta.width, height: meta.height } : undefined;
}
