// Where a Markdown entry's front matter is. This is the ONE reader of the `---` lines: reading, writing, the body,
// search, the diff and the merge all ask it, so they can never disagree about where the fields end (issue #32: they
// did, and a save wrote a second set of fields above the first).
//
// It reads what Astro reads: an optional byte order mark (the hidden mark some Windows programs put first), blank
// lines before the first `---`, spaces after a `---`, Windows line ends, and a closing `---` that ends the file.
// A text that looks like front matter but that the site could not read is refused, never written over.

const OPEN = /^\uFEFF?(?:[ \t]*\r?\n)*---[ \t]*\r?\n/;
const PLAIN_OPEN = /^\uFEFF?---\r?\n/;
/** A `key:` line. The looser forms need one, so a rule (`---`) between two paragraphs is never taken for fields. */
const KEY = /^(?:"[^"\r\n]*"|'[^'\r\n]*'|[\p{L}\p{N}_$@][\p{L}\p{N}_$@./-]*)[ \t]*:(?:[ \t\r\n]|$)/u;
const TOML = /^\uFEFF?(?:[ \t]*\r?\n)*\+\+\+[ \t]*\r?\n\s*[\w."'-]+[ \t]*=[\s\S]*?\n\+\+\+[ \t]*(?:\r?\n|$)/;

/** Front matter that cannot be read: `code` is 'front-matter', the message is for the writer. */
export class FrontmatterError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FrontmatterError';
    this.code = 'front-matter';
  }
}

/** True when the first line that is not blank or a comment is a `key:` line. */
const keyed = (inner) => KEY.test(inner.replace(/^(?:[ \t]*(?:#[^\n]*)?\r?\n)+/, ''));

/**
 * The front matter's place in the text, or null when there is none:
 * `open` is where the fields start (after the first `---` line), `close` where the closing `---` starts, and `end`
 * where the body starts.
 */
export function frontmatterAt(text) {
  const head = OPEN.exec(text);
  if (!head) return null;
  const open = head[0].length;
  const fence = /(?<=\n)---[ \t]*(?:\r?\n|$)/g;
  fence.lastIndex = open;
  const m = fence.exec(text);
  if (!m) return null;
  const at = { open, close: m.index, end: m.index + m[0].length };
  const inner = text.slice(open, at.close);
  if (PLAIN_OPEN.test(text) && (/^---\r?\n$/.test(m[0]) || (!inner && at.end === text.length))) return at;
  return keyed(inner) ? at : null;
}

/** Throws a FrontmatterError when the text starts with fields that cannot be read (and so must not be added to). */
export function assertReadable(text) {
  if (frontmatterAt(text)) return;
  const head = OPEN.exec(text);
  if (head && KEY.test(text.slice(head[0].length)))
    throw new FrontmatterError('The fields at the top of this file have no end: put a line with only --- after the last one.');
  if (TOML.test(text)) throw new FrontmatterError('The fields at the top of this file are TOML (between +++ lines). Markstage reads YAML, between --- lines.');
}

/** The body after the front matter (the whole text when there is none). */
export const bodyOf = (text) => text.slice(frontmatterAt(text)?.end ?? 0);

/** The text in two: the front matter with its `---` lines ('' when there is none), and the body. */
export function splitFrontmatter(text) {
  const end = frontmatterAt(text)?.end ?? 0;
  return { frontmatter: text.slice(0, end), body: text.slice(end) };
}

/** True when the text starts with a front matter block. */
export const hasFrontmatter = (text) => frontmatterAt(text) !== null;
