// The video block: written in the Markdown as
//   <div class="video" data-video="<id>" data-title="..." data-length="4:12" data-date="2026-12-01" data-poster="posts/x.svg">
//   a sentence about the video, then a list of chapters such as "1:20 Setting up", then </div>.
// It is built as a poster with a play button. The player is made only on a click (components/article/video.ts), so
// the page makes no request to the video host before that. The same data feeds the page's VideoObject markup.
import { all, hasClass, kids, replaceWith, text, type El } from './dom';
import { decodeEntities, escapeAttr, escapeHtml } from './text';
import { iconSvg } from '../../components/ui/icons';

export interface Chapter {
  at: number;
  label: string;
}
export interface VideoData {
  id: string;
  title: string;
  description: string;
  /** the length as written ("4:12") */
  length: string;
  /** the length in seconds */
  seconds: number;
  date?: string;
  /** a path under src/assets/uploads/ */
  poster?: string;
  chapters: Chapter[];
}

const CLOCK = /^((?:\d{1,2}:)?\d{1,2}:\d{2})\s+(.+)$/;

/** "1:20" -> 80, "1:02:03" -> 3723. */
export function seconds(clockText: string): number {
  return clockText.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

/** 80 -> "1:20", 3723 -> "1:02:03". */
export function clock(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** 80 -> "PT1M20S" (the length format search engines read). */
export function isoDuration(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || (!h && !m) ? `${s}S` : ''}`;
}

const attr = (el: El, name: string) => decodeEntities(el.attributes[name] ?? '');
const blocks = (root: El) => all(root).filter((e) => e.name === 'div' && hasClass(e, 'video') && 'data-video' in e.attributes);

function read(el: El): VideoData {
  const parts = kids(el);
  const para = parts.find((k) => k.name === 'p');
  const list = parts.find((k) => k.name === 'ul' || k.name === 'ol');
  const chapters = list
    ? kids(list)
        .map((li) => CLOCK.exec(text(li)))
        .filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({ at: seconds(m[1]), label: m[2] }))
    : [];
  const length = attr(el, 'data-length');
  return {
    id: attr(el, 'data-video'),
    title: attr(el, 'data-title'),
    description: para ? text(para) : '',
    length,
    seconds: length ? seconds(length) : 0,
    date: attr(el, 'data-date') || undefined,
    poster: attr(el, 'data-poster') || undefined,
    chapters,
  };
}

/** The page's video blocks, read only. */
export const readVideos = (root: El): VideoData[] => blocks(root).map(read);

export interface VideoWords {
  /** "Play video: {title}" */
  play: (title: string) => string;
  chapters: string;
}
type Poster = (src: string) => { src: string; width?: number; height?: number } | undefined;

/** Replaces each video block with its poster, caption and chapter buttons; returns what it read. */
export function enhanceVideos(root: El, words: VideoWords, poster: Poster): VideoData[] {
  const out: VideoData[] = [];
  for (const el of blocks(root)) {
    const v = read(el);
    out.push(v);
    const pic = v.poster ? poster(v.poster) : undefined;
    const img = pic ? `<img src="${escapeAttr(pic.src)}" alt="" role="presentation"${pic.width ? ` width="${pic.width}" height="${pic.height}"` : ''} loading="lazy" decoding="async">` : '';
    const chapters = v.chapters.length
      ? `<ol class="video__chapters" aria-label="${escapeAttr(words.chapters)}">${v.chapters
          .map((c) => `<li><button type="button" class="video__chapter" data-seek="${c.at}"><time datetime="${isoDuration(c.at)}">${clock(c.at)}</time> <span>${escapeHtml(c.label)}</span></button></li>`)
          .join('')}</ol>`
      : '';
    replaceWith(
      el,
      `<figure class="video" data-video-block data-video-id="${escapeAttr(v.id)}">` +
        `<div class="video__frame"><button type="button" class="video__play" data-video-play aria-label="${escapeAttr(words.play(v.title))}">${img}` +
        `<span class="video__icon">${iconSvg('play', 28, 2)}</span>${v.length ? `<span class="video__len">${escapeHtml(v.length)}</span>` : ''}</button></div>` +
        `<figcaption class="video__cap"><strong class="video__title">${escapeHtml(v.title)}</strong>${v.description ? ` ${escapeHtml(v.description)}` : ''}</figcaption>${chapters}</figure>`,
    );
  }
  return out;
}
