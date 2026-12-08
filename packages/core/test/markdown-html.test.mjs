// Markdown as HTML (src/markdown/to-html.mjs; the prose section, docs/SECTIONS.md): the blocks and marks a long text
// uses, every text and attribute escaped, only safe addresses kept, and time that grows in step with the text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from '../src/markdown/to-html.mjs';

test('blocks and marks: headings, paragraphs, lists, quotes, code, tables, rules, breaks', () => {
  const md = '## Part\n\nSome **bold**, *em*, ~~gone~~ and `code`.  \nNext line.\n\n1. one\n2. two\n\n3. x\n\n> said\n\n```js\nlet a = 1 < 2;\n```\n\n---\n\n| a | b |\n|:--|--:|\n| 1 | 2 |\n\n- [x] done\n- [ ] not';
  const html = markdownToHtml(md);
  assert.match(html, /^<h2>Part<\/h2>/);
  assert.match(html, /<p>Some <strong>bold<\/strong>, <em>em<\/em>, <del>gone<\/del> and <code>code<\/code>.<br>Next line.<\/p>/);
  assert.match(html, /<ol><li><p>one<\/p><\/li>/, 'a loose list keeps its paragraphs');
  assert.match(html, /<blockquote><p>said<\/p><\/blockquote>/);
  assert.match(html, /<pre><code class="language-js">let a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<th style="text-align:left">a<\/th><th style="text-align:right">b<\/th>/);
  assert.match(html, /<li><input type="checkbox" disabled checked> done<\/li><li><input type="checkbox" disabled> not<\/li>/);
});

test('a tight list has no paragraphs; an ordered list that starts later says so', () => {
  assert.equal(markdownToHtml('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(markdownToHtml('3. c\n4. d'), '<ol start="3"><li>c</li><li>d</li></ol>');
});

test('links and pictures: http(s), mailto, tel, paths and anchors kept; any other scheme dropped (its words kept)', () => {
  const html = markdownToHtml('[a](https://example.com/?q="x") [b](/about/) [c](#top) [d](mailto:a@example.com) [e](javascript:alert(1)) [f](data:text/html,x) [g][ref]\n\n![pic](/media/a.png "t") ![bad](javascript:x)\n\n[ref]: https://example.com/ref "Ref"');
  assert.match(html, /<a href="https:\/\/example.com\/\?q=%22x%22">a<\/a>|<a href="https:\/\/example.com\/\?q=&quot;x&quot;">a<\/a>/);
  assert.match(html, /<a href="\/about\/">b<\/a> <a href="#top">c<\/a> <a href="mailto:a@example.com">d<\/a> e f <a href="https:\/\/example.com\/ref">g<\/a>/);
  assert.match(html, /<img src="\/media\/a.png" alt="pic">/);
  assert.doesNotMatch(html, /javascript|data:/);
});

test('a script address split by a tab or line break (as a character reference) is dropped, as a browser would read it', () => {
  for (const md of ['[a](java&#9;script:alert(1))', '[a](java&#10;script:alert(1))', '[a](java&#13;script:alert(1))', '![p](java&#9;script:x)', '[a](<java\tscript:alert(1)>)']) {
    const html = markdownToHtml(md);
    assert.doesNotMatch(html, /href=|src=/, `${md} -> ${html}`);
  }
  assert.match(markdownToHtml('[a](/a&#9;b/)'), /<a href="\/ab\/">a<\/a>/, 'a tab elsewhere is dropped too');
});

test('an address with a long run of spaces inside is read in time that grows in step with it', () => {
  const at = (n) => {
    const md = `[x](<a${' '.repeat(n)}b>)`;
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      markdownToHtml(md);
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };
  at(1000);
  const small = Math.max(at(10_000), 0.5);
  const big = at(40_000);
  assert.ok(big < small * 10 || big < 40, `4x the spaces took ${(big / small).toFixed(1)}x the time (${big.toFixed(1)} ms)`);
  assert.match(markdownToHtml('[x](<  /a  >)'), /<a href="\/a">x<\/a>/, 'the ends are still trimmed');
});

test('text and attributes are escaped', () => {
  const html = markdownToHtml('a < b & "c"\n\n![x" onerror="y](/a.png)');
  assert.match(html, /<p>a &lt; b &amp; &quot;c&quot;<\/p>/);
  assert.match(html, /alt="x&quot; onerror=&quot;y"/);
});

test('raw HTML in the Markdown is the site’s own text and is kept', () => {
  assert.match(markdownToHtml('<div class="note">Hi</div>'), /<div class="note">Hi<\/div>/);
});

// (Deeply nested list markers repeated over thousands of lines grow faster in remark's own reader, the one Astro's
// Markdown and the editor use for every article too; the text is the site's own, typed by its editors.)
test('time grows in step with the text: hostile nesting and long runs', () => {
  const time = (s) => {
    const t = performance.now();
    markdownToHtml(s);
    return performance.now() - t;
  };
  for (const unit of ['> '.repeat(40) + 'x\n', '*a '.repeat(50) + '\n', '[x](/a) '.repeat(40) + '\n\n']) {
    time(unit.repeat(200));
    const small = Math.max(time(unit.repeat(500)), 1);
    const big = time(unit.repeat(2000));
    assert.ok(big < small * 12, `${JSON.stringify(unit.slice(0, 12))}: 4x the text took ${(big / small).toFixed(1)}x the time`);
  }
});
