// The article boxes of the company template, Markdown side: the HTML shapes of key takeaways, the call-to-action
// card, numbered steps, key-number tiles, the sources list, a table that stacks on a phone, a video and the FAQ,
// as Markstage block codecs. The editor side (node views, settings, inserter drawings) is ./editor.ts. Plain ESM: the
// server, the dev integration and the browser all load this file. Every box takes an editor's lock as
// `data-lock="move remove edit"` (any of the three) at the end of its opening tag, read into attrs.lock.
import { decodeHtml, definePack, escAttr, escHtml, hasTags, htmlToInline, inlineToHtml, paragraph } from '@markstage/core';

const inlineOf = (node) => node.content?.[0]?.content ?? [];

// ---------- one-line boxes ----------

const CALLOUT = /^<div class="callout"><p class="callout-heading"><strong>(.*?)<\/strong><\/p>(?:<p>(.*?)<\/p>)?<p class="callout-action"><a class="button" href="([^"]*)" data-cta>(.*?)<\/a><\/p><\/div>$/;
const STATS = /^<div class="stats">((?:<p class="stat">.*?<\/p>)+)<\/div>$/;
const STAT = /<p class="stat"><span class="stat__num" data-count="([\d.]+)"(?: data-decimals="(\d+)")?>([^<]*)<\/span> <span class="stat__label">([^<]*)<\/span><\/p>/g;

/** The data-count of a key figure: its digits and decimal point ("91%" -> "91", "1,200" -> "1200", "1.5" -> "1.5"). */
export const statCount = (num) => num.replace(/[^\d.]/g, '');
/** The data-decimals of a key figure: how many digits follow its decimal point. */
export const statDecimals = (num) => (statCount(num).split('.')[1] ?? '').length;

const callout = {
  name: 'callout',
  kind: 'line',
  parse(line) {
    const m = CALLOUT.exec(line);
    if (!m) return null;
    const [, heading, text, href, button] = m;
    if (hasTags(heading) || hasTags(button)) return null;
    return {
      type: 'callout',
      attrs: { heading: decodeHtml(heading), button: decodeHtml(button), href: decodeHtml(href) },
      content: [paragraph(text === undefined || text === '' ? [] : htmlToInline(text))],
    };
  },
  print(node) {
    const a = node.attrs ?? {};
    const inline = inlineOf(node);
    const text = inline.length ? `<p>${inlineToHtml(inline)}</p>` : '';
    // every call to action opens the booking dialog (data-cta); the address is only the fallback without scripts
    return `<div class="callout"><p class="callout-heading"><strong>${escHtml(a.heading ?? '')}</strong></p>${text}<p class="callout-action"><a class="button" href="${escAttr(a.href ?? '')}" data-cta>${escHtml(a.button ?? '')}</a></p></div>`;
  },
};

const stats = {
  name: 'stats',
  kind: 'line',
  parse(line) {
    const m = STATS.exec(line);
    if (!m) return null;
    const rows = [...m[1].matchAll(STAT)].map(([, , , num, label]) => ({ num: decodeHtml(num), label: decodeHtml(label) }));
    return rows.length ? { type: 'stats', attrs: { stats: rows } } : null;
  },
  print(node) {
    const row = (s) => {
      const num = s.num ?? '';
      const dec = statDecimals(num);
      return `<p class="stat"><span class="stat__num" data-count="${statCount(num)}"${dec ? ` data-decimals="${dec}"` : ''}>${escHtml(num)}</span> <span class="stat__label">${escHtml(s.label ?? '')}</span></p>`;
    };
    return `<div class="stats">${(node.attrs?.stats ?? []).map(row).join('')}</div>`;
  },
};

// ---------- wrap boxes: an opening line, Markdown, a closing line ----------

const TAKEAWAYS_OPEN = '<aside class="takeaways" aria-label="Key takeaways">';
const TAKEAWAYS_TITLE = '**Key takeaways**';
const SOURCES_OPEN = '<aside class="sources" aria-label="Sources">';
const SOURCES_TITLE = '**Sources**';
const FAQ_OPEN = /^<details>\n<summary><h3>(.*)<\/h3><\/summary>$/;
const VIDEO_OPEN = /^<div class="video" data-video="([^"]*)" data-title="([^"]*)"(?: data-length="([^"]*)")?(?: data-date="([^"]*)")?(?: data-poster="([^"]*)")?>$/;

/** A wrap that is one fixed opening line (+ an optional fixed title) and a fixed closing line. */
const fixedWrap = (name, openLine, closeLine, title, extra = {}) => ({
  name,
  kind: 'wrap',
  open: (html) => (html === openLine ? { close: closeLine, ...(title ? { title } : {}) } : null),
  printOpen: () => (title ? `${openLine}\n\n${title}` : openLine),
  printClose: () => closeLine,
  ...extra,
});

const faq = {
  name: 'faq',
  kind: 'wrap',
  open(html) {
    const f = FAQ_OPEN.exec(html);
    return f && !hasTags(f[1]) ? { attrs: { question: decodeHtml(f[1]) }, close: '</details>' } : null;
  },
  printOpen: (node) => `<details>\n<summary><h3>${escHtml(node.attrs?.question ?? '')}</h3></summary>`,
  printClose: () => '</details>',
};

/** A video: its settings are in the opening tag; a sentence and the chapter list are the Markdown inside. */
const video = {
  name: 'video',
  kind: 'wrap',
  open(html) {
    const m = VIDEO_OPEN.exec(html);
    if (!m) return null;
    const [, id, title, length, date, poster] = m;
    const attrs = { id: decodeHtml(id), title: decodeHtml(title), length: length ? decodeHtml(length) : '', date: date ? decodeHtml(date) : '', poster: poster ? decodeHtml(poster) : '' };
    return { attrs, close: '</div>' };
  },
  printOpen(node) {
    const a = node.attrs ?? {};
    const opt = (name, v) => (v ? ` data-${name}="${escAttr(v)}"` : '');
    return `<div class="video" data-video="${escAttr(a.id ?? '')}" data-title="${escAttr(a.title ?? '')}"${opt('length', a.length)}${opt('date', a.date)}${opt('poster', a.poster)}>`;
  },
  printClose: () => '</div>',
};

// ---------- an editor's lock on one box ----------

const LOCK_WORDS = ['move', 'remove', 'edit'];
const LOCK_AT_END = / data-lock="([a-z ]*)">/;

/** The opening tag without its data-lock, and the lock as written; html null when the value is not a lock. */
function takeLock(html) {
  const end = html.indexOf('>') + 1;
  const m = LOCK_AT_END.exec(html.slice(0, end));
  if (!m || m.index + m[0].length !== end) return { html, lock: null };
  const words = m[1].split(' ');
  if (words.some((w) => !LOCK_WORDS.includes(w)) || new Set(words).size !== words.length) return { html: null, lock: null };
  return { html: html.slice(0, m.index) + html.slice(end - 1), lock: m[1] };
}

/** attrs.lock as data-lock writes it: the words as found, or {move, remove, edit} in that order. */
const lockText = (lock) => (typeof lock === 'string' ? lock : lock && typeof lock === 'object' ? LOCK_WORDS.filter((w) => lock[w]).join(' ') : '');

/** The opening tag with the node's lock at its end (no lock: unchanged). */
function putLock(html, node) {
  const text = lockText(node?.attrs?.lock);
  if (!text) return html;
  const end = html.indexOf('>');
  return `${html.slice(0, end)} data-lock="${text}"${html.slice(end)}`;
}

const withLock = (attrs, lock) => (lock ? { ...attrs, lock } : attrs);

/** A box that also reads and writes data-lock on its opening tag. */
const lockable = (b) =>
  b.kind === 'line'
    ? {
        ...b,
        parse(line) {
          const { html, lock } = takeLock(line);
          const node = html === null ? null : b.parse(html);
          return node && lock ? { ...node, attrs: withLock(node.attrs, lock) } : node;
        },
        print: (node) => putLock(b.print(node), node),
      }
    : {
        ...b,
        open(html) {
          const t = takeLock(html);
          const open = t.html === null ? null : b.open(t.html);
          return open && t.lock ? { ...open, attrs: withLock(open.attrs, t.lock) } : open;
        },
        printOpen: (node) => putLock(b.printOpen(node), node),
      };

export default definePack({
  name: 'company-articles',
  blocks: [
    callout,
    stats,
    fixedWrap('takeaways', TAKEAWAYS_OPEN, '</aside>', TAKEAWAYS_TITLE),
    fixedWrap('sources', SOURCES_OPEN, '</aside>', SOURCES_TITLE),
    fixedWrap('steps', '<div class="steps">', '</div>'),
    fixedWrap('tableStack', '<div class="table-stack">', '</div>'),
    video,
    faq,
  ].map(lockable),
});
