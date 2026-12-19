// YAML frontmatter of a Markdown entry: read it as an object (frontmatter-write.mjs writes it, key by key).
import YAML from 'yaml';
import { assertReadable, frontmatterAt } from './frontmatter-range.mjs';

export { bodyOf, hasFrontmatter } from './frontmatter-range.mjs';

/** The frontmatter as an object ({} when there is none). Throws on invalid YAML, and on fields it cannot read. */
export function readFrontmatter(text) {
  const at = frontmatterAt(text);
  if (!at) {
    assertReadable(text);
    return {};
  }
  const data = YAML.parse(text.slice(at.open, at.close));
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}
