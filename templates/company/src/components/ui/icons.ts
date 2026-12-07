// The site's icons: a chosen set of Lucide line icons, kept as files in src/icons/ (their licence is beside them), so
// a new site needs no icon package. An icon is drawn into the page when the site is built: no icon script or font.
// To add one, save its SVG from lucide.dev/icons into src/icons/ under its Lucide name.
const files = import.meta.glob<string>('../../icons/*.svg', { eager: true, query: '?raw', import: 'default' });

const inner = new Map<string, string>();
for (const [file, svg] of Object.entries(files)) {
  const name = file.split('/').pop()!.replace(/\.svg$/, '');
  inner.set(name, svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/)?.[1].replace(/\n\s*/g, '').trim() ?? '');
}

/** The inside of an icon's 24 by 24 SVG. An unknown name stops the build, so a typo never ships an empty box. */
export function iconInner(name: string): string {
  const found = inner.get(name);
  if (found === undefined) throw new Error(`No icon named "${name}" in src/icons/ (add its SVG from lucide.dev/icons)`);
  return found;
}

/** A decorative icon as an SVG string, for HTML built outside a component. */
export const iconSvg = (name: string, size = 16, stroke = 2) =>
  `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconInner(name)}</svg>`;

export const iconNames = () => [...inner.keys()].sort();
