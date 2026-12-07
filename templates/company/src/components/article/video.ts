// The video block: the player is made only when the reader clicks the poster or a chapter. Until then the page has no
// frame, no request to the video host and no cookie. The player comes from the host's no-cookie address.
const HOST = 'https://www.youtube-nocookie.com/embed/';

function play(block: HTMLElement, start = 0) {
  const id = block.dataset.videoId;
  const frame = block.querySelector<HTMLElement>('.video__frame');
  if (!id || !frame) return;
  const title = block.querySelector('.video__title')?.textContent ?? '';
  const src = `${HOST}${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1${start ? `&start=${Math.floor(start)}` : ''}`;
  let frameEl = frame.querySelector('iframe');
  if (!frameEl) {
    frameEl = document.createElement('iframe');
    frameEl.title = title;
    frameEl.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture';
    frameEl.allowFullscreen = true;
    frameEl.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.replaceChildren(frameEl);
  }
  frameEl.src = src;
  block.setAttribute('data-playing', '');
  frameEl.focus();
}

export function initVideo(): void {
  for (const block of document.querySelectorAll<HTMLElement>('[data-video-block]')) {
    block.querySelector('[data-video-play]')?.addEventListener('click', () => play(block));
    for (const chapter of block.querySelectorAll<HTMLElement>('[data-seek]')) {
      chapter.addEventListener('click', () => play(block, Number(chapter.dataset.seek)));
    }
  }
}
