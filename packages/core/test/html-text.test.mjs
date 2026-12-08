// htmlText (src/html-text.mjs): the one way an HTML field becomes plain text for structured data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode } from '../src/html-tree.mjs';
import { decodeEntities, htmlText } from '../src/html-text.mjs';

test('tags become spaces and white space collapses', () => {
  assert.equal(htmlText('<p>Who are <b>we</b>?</p>\n<p>Us.</p>'), 'Who are we ? Us.');
  assert.equal(htmlText('  a\t\tb \n\n c  '), 'a b c');
  assert.equal(htmlText('<ul><li>One</li><li>Two</li></ul>'), 'One Two');
  assert.equal(htmlText('line<br/>break<br>here'), 'line break here');
});

test('named entities become their characters', () => {
  assert.equal(htmlText('Tom &amp; Jerry'), 'Tom & Jerry');
  assert.equal(htmlText('She said &quot;hi&quot; &#39;twice&#39;'), 'She said "hi" \'twice\'');
  assert.equal(htmlText('It&rsquo;s &ldquo;fine&rdquo; &ndash; really&hellip;'), 'It’s “fine” – really…');
  assert.equal(htmlText('caf&eacute; &Eacute;cole &copy; 2026 &euro;5'), 'café École © 2026 €5');
  assert.equal(htmlText('2 &lt; 3 &amp;&amp; 4 &gt; 3'), '2 < 3 && 4 > 3');
});

test('numeric entities become their characters, in decimal and in hex', () => {
  assert.equal(htmlText('it&#8217;s'), 'it’s');
  assert.equal(htmlText('it&#x2019;s'), 'it’s');
  assert.equal(htmlText('it&#X2019;s'), 'it’s');
  assert.equal(htmlText('smile &#128512;'), 'smile 😀');
});

test('non-breaking and other odd spaces become one normal space', () => {
  assert.equal(htmlText('a&nbsp;b'), 'a b');
  assert.equal(htmlText('a&nbsp;&nbsp;&nbsp;b'), 'a b');
  assert.equal(htmlText('a&#160;b&#xA0;c'), 'a b c');
  assert.equal(htmlText('a b c d　e'), 'a b c d e');
  assert.equal(htmlText('&nbsp;Leading and trailing&nbsp;'), 'Leading and trailing');
  assert.equal(htmlText('pre&shy;fix&zwj;ed&#8203;'), 'prefixed', 'soft hyphens and zero-width characters vanish');
  assert.equal(htmlText('<p>&nbsp;</p>'), '');
});

test('what is not an entity, or not a tag, is left alone', () => {
  assert.equal(htmlText('AT&T and R&D'), 'AT&T and R&D');
  assert.equal(htmlText('&bogus; and &#0; and &#xD800; and &#9999999999;'), '&bogus; and &#0; and &#xD800; and &#9999999999;');
  assert.equal(htmlText('if a < b and c > d'), 'if a < b and c > d');
  assert.equal(htmlText('1 <2 or 3> 1'), '1 <2 or 3> 1', 'a tag name starts with a letter');
});

test('an entity is decoded once: text that says &amp;nbsp; keeps saying &nbsp;', () => {
  assert.equal(htmlText('use &amp;nbsp; for a space'), 'use &nbsp; for a space');
  assert.equal(htmlText('&lt;b&gt;bold&lt;/b&gt;'), '<b>bold</b>', 'an escaped tag is text, not a tag');
});

test('comments, scripts and styles are not text', () => {
  assert.equal(htmlText('a<!-- hidden -->b<script>alert(1)</script>c<style>p{}</style>d'), 'a b c d');
});

test('nothing and numbers', () => {
  assert.equal(htmlText(undefined), '');
  assert.equal(htmlText(null), '');
  assert.equal(htmlText(''), '');
  assert.equal(htmlText(42), '42');
});

test('the Library’s reader uses the same decoder', () => {
  assert.equal(decode('&eacute;&#160;&amp;'), decodeEntities('&eacute;&#160;&amp;'));
  assert.equal(decode('&Eacute;'), 'É');
});
