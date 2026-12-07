// The top of the canvas as the article page draws it: disclosure, title, byline row and cover
// (src/components/article/PostHeader.astro). The title is edited in place and the cover on the canvas; the author and
// the date open Post settings at their field.
import type { HeadCtx } from '@markstage/editor/pack';

const formatDate = (d: unknown) => {
  const t = new Date(String(d));
  return Number.isNaN(t.valueOf()) ? String(d) : t.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

const make = (tag: string, cls: string, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

export async function head(ctx: HeadCtx): Promise<HTMLElement> {
  const fm = ctx.entry.frontmatter as { author?: string; date?: string; modified?: string; disclosure?: string; cover?: { src?: string; alt?: string } };
  const wrap = document.createElement('div');
  wrap.className = 'post__head';
  const author = fm.author ? await ctx.getEntry('authors', fm.author) : null;
  const name = String(author?.data?.name ?? fm.author ?? '');
  const byline = ctx.setting(make('span', 'post__author', name || 'Add an author'), 'author', 'Author');
  const date = ctx.setting(make('span', '', fm.date ? formatDate(fm.date) : 'Add a date'), 'date', 'Publish date');
  const meta = make('div', 'post__meta sep-row');
  meta.append(byline, date);
  if (fm.date && fm.modified && new Date(String(fm.modified)).valueOf() - new Date(String(fm.date)).valueOf() > 86_400_000) {
    meta.append(make('span', '', `Updated ${formatDate(fm.modified)}`));
  }
  if (fm.disclosure) wrap.append(make('p', 'post__disclosure', fm.disclosure));
  wrap.append(ctx.title('h1', 'post__title'), meta);
  // the cover is edited on the canvas (upload, crop, alt text, remove); with none, a place to add one
  let fig: HTMLElement | null = null;
  if (fm.cover?.src) {
    fig = make('figure', 'frame post__cover');
    fig.append(Object.assign(document.createElement('img'), { src: ctx.media(fm.cover.src), alt: fm.cover.alt || ctx.entry.title }));
  }
  wrap.append(ctx.image(fig, 'cover.src'));
  return wrap;
}
