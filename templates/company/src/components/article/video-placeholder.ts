// The demo posts use a video address made only of the letter x. It is not a real video, so the player shows an error
// when it is played. A block with such an address says so plainly on its poster, and a site with its own video
// addresses never sees this: any other address is left alone.

/** True for the demo's placeholder address (letters x only, such as eleven of them). */
export const isPlaceholderVideo = (id: string): boolean => /^x+$/i.test(id.trim());

const BLOCK = /(<figure class="video" data-video-block(?:="")? data-video-id="([^"]*)">\s*<div class="video__frame">)/g;

/**
 * Puts `note` on the poster of every video block whose address is the placeholder: a small label over the picture,
 * outside the play button so it does not change the button's name. `html` is the article body after it was finished.
 */
export function noteOnPlaceholderPosters(html: string, note: string): string {
  const label = note.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return html.replace(BLOCK, (all, open: string, id: string) => (isPlaceholderVideo(id) ? `${open}<span class="video__note" data-video-placeholder>${label}</span>` : all));
}
