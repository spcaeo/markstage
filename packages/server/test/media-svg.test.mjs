// Safe SVG (media/svg.mjs): what a clean SVG keeps, and, for each way an SVG can run code or reach another site, the
// test that it does not survive. The cleaned file is checked again by an invariant (no script, handler, outside address),
// and a seeded fuzz of mutated files holds to it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanSvg } from '../src/media/svg.mjs';

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const XL = 'xmlns:xlink="http://www.w3.org/1999/xlink"';
const clean = (svg, ...more) => cleanSvg(Buffer.from(svg, 'utf8'), ...more);
const out = (svg) => clean(svg).buffer.toString('utf8');
const refused = (svg, re, why) => assert.throws(() => clean(svg), (e) => e.status === 415 && re.test(e.message), why ?? String(re));

// What the cleaned file must never hold, whatever went in (checked on every output).
function invariant(text) {
  assert.ok(!/<script|<foreignObject|<iframe|<animate|<set\b|<a\b|<!DOCTYPE|<!ENTITY|<\?/i.test(text), `no dangerous element: ${text.slice(0, 200)}`);
  // tags and style text are what a browser acts on (text content has its < and > written as entities)
  const tags = text.match(/<[^>]*>/g) ?? [];
  const styles = [...text.matchAll(/<style\b[^>]*>([^<]*)<\/style>/g)].map((m) => m[1]);
  for (const tag of tags) {
    assert.ok(!/\son[a-z]+\s*=/i.test(tag), `no event handler: ${tag.slice(0, 100)}`);
    for (const m of tag.matchAll(/\b(?:href|src)="([^"]*)"/g)) assert.ok(/^#[^\s]+$|^data:image\/(png|jpeg|gif|webp);base64,/.test(m[1]), `an address that leaves the file: ${m[1].slice(0, 60)}`);
  }
  for (const code of [...tags, ...styles]) {
    assert.ok(!/javascript:|vbscript:|@import|expression\(/i.test(code), `no script address: ${code.slice(0, 100)}`);
    for (const m of code.matchAll(/url\(\s*["']?([^)"']*)/g)) assert.ok(m[1].startsWith('#'), `url() that leaves the file: ${m[1]}`);
  }
  // no tag names another site (the namespace itself aside): CSS text may say anything inside a string, it loads nothing
  for (const tag of tags) assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(tag.replace(/data:image[^"]*/g, '')), `no outside address of any kind: ${tag.slice(0, 100)}`);
}

const LOGO = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: an editor -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg ${NS} ${XL} viewBox="0 0 120 40" width="240" height="80" role="img" aria-label="Example Co">
  <title>Example Co</title>
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b1015"/><stop offset="1" stop-color="#c4f000"/></linearGradient>
    <clipPath id="c"><rect width="120" height="40"/></clipPath>
    <style type="text/css"><![CDATA[ .a{fill:url(#g)} .b path{stroke:#000;stroke-width:2} @media (max-width:10px){.a{opacity:.5}} @keyframes spin{from{opacity:0}to{opacity:1}} ]]></style>
    <symbol id="dot"><circle r="3"/></symbol>
  </defs>
  <g clip-path="url(#c)" class="a b" transform="translate(2 2)">
    <path d="M0 0L10 10z" fill="url(#g)" data-name="shape"/>
    <use xlink:href="#dot" x="5"/>
    <text x="1" y="2" font-family="Inter, sans-serif">Ex<tspan dy="1">ample &amp; Co</tspan></text>
    <image width="2" height="2" xlink:href="data:image/png;base64,iVBORw0KGgo="/>
  </g>
</svg>`;

describe('what a clean logo keeps', () => {
  test('shapes, gradients, clip paths, styles with classes, text, use of a symbol, a picture embedded as data, the size', () => {
    const r = clean(LOGO);
    const t = r.buffer.toString('utf8');
    assert.deepEqual(r.removed, []);
    assert.deepEqual([r.width, r.height], [240, 80]);
    assert.ok(t.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"`), t.slice(0, 120));
    for (const keep of ['<linearGradient id="g"', '<stop offset="0" stop-color="#0b1015"/>', '<clipPath id="c">', 'fill:url(#g)', '@media (max-width:10px)', '-spin{from{opacity:0}to{opacity:1}}', '<use href="#dot" x="5"/>', '<tspan dy="1">ample &amp; Co</tspan>', 'href="data:image/png;base64,iVBORw0KGgo="', 'data-name="shape"', 'aria-label="Example Co"', '<title>Example Co</title>']) assert.ok(t.includes(keep), keep);
    invariant(t);
  });

  test('cleaning twice gives the same file (nothing is added or lost the second time)', () => {
    const once = out(LOGO);
    assert.equal(out(once), once);
  });

  test('the size comes from the viewBox when there is no width and height; none is no size', () => {
    assert.deepEqual([clean(`<svg ${NS} viewBox="0 0 30 15"/>`).width, clean(`<svg ${NS} viewBox="0 0 30 15"/>`).height], [30, 15]);
    assert.deepEqual([clean(`<svg ${NS}/>`).width, clean(`<svg ${NS}/>`).height], [null, null]);
    assert.equal(clean(`<svg ${NS} width="64px" height="32px"/>`).width, 64);
  });

  test('a file with no namespace, or with the svg prefix, is still an SVG; entities and a BOM are read', () => {
    assert.ok(out('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>').startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(out(`<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:path d="M0 0"/></s:svg>`).includes('<path d="M0 0"/>'));
    assert.ok(out(`﻿<svg ${NS}><text>caf&#233; &#x1F600; &lt;3</text></svg>`).includes('café 😀 &lt;3'));
  });
});

describe('threats: each way an SVG can run code or reach out', () => {
  test('a script, in any place, with any case or namespace; an event handler on any element', () => {
    for (const bad of [
      `<svg ${NS}><script>alert(1)</script></svg>`,
      `<svg ${NS}><g><script type="text/javascript"><![CDATA[alert(1)]]></script></g></svg>`,
      `<svg ${NS} onload="alert(1)"/>`,
      `<svg ${NS}><path d="M0 0" onclick="alert(1)" onmouseover="x()" onfocus="x()"/></svg>`,
      `<svg ${NS}><svg:script xmlns:svg="http://www.w3.org/2000/svg">alert(1)</svg:script></svg>`,
      `<svg ${NS}><g xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></g></svg>`,
      `<svg ${NS}><html:script xmlns:html="http://www.w3.org/1999/xhtml">alert(1)</html:script></svg>`,
    ]) {
      const r = clean(bad);
      invariant(r.buffer.toString('utf8'));
      assert.ok(r.removed.length, bad);
    }
    const r = clean(`<svg ${NS}><script>x</script><path onclick="x()" d="M0 0"/></svg>`);
    assert.deepEqual(r.removed, ['a script', 'event handlers (onclick, onload, …)']);
    assert.equal(r.buffer.toString(), `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>`);
  });

  test('foreignObject (HTML inside the picture) goes with everything in it', () => {
    const r = clean(`<svg ${NS}><foreignObject width="10" height="10"><body xmlns="http://www.w3.org/1999/xhtml" onload="alert(1)"><iframe src="https://evil.example"/><img src="x" onerror="alert(1)"/></body></foreignObject><circle r="1"/></svg>`);
    assert.equal(r.buffer.toString(), `<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>`);
    assert.deepEqual(r.removed, ['foreignObject (HTML inside the picture)']);
  });

  test('links: the link goes, what it wrapped stays; an href that is not #id is dropped, from use, image, gradients and everything else', () => {
    assert.equal(out(`<svg ${NS} ${XL}><a xlink:href="javascript:alert(1)"><circle r="1"/></a><a href="https://evil.example"><rect/></a></svg>`), `<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/><rect/></svg>`);
    for (const href of ['https://evil.example/x.svg#a', '//evil.example/x', 'javascript:alert(1)', ' javascript:alert(1)', 'jav&#x09;ascript:alert(1)', 'data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'file:///etc/passwd', 'x.svg#a', '../x.svg', '']) {
      const t = out(`<svg ${NS} ${XL}><use xlink:href="${href}"/><use href="${href}"/><image href="${href}" width="1" height="1"/><linearGradient href="${href}"/></svg>`);
      invariant(t);
      assert.ok(!/<image/.test(t), `an image with no picture of its own goes: ${href}`);
    }
    assert.ok(out(`<svg ${NS}><use href="#ok"/></svg>`).includes('<use href="#ok"/>'));
  });

  test('animation can rewrite an href into javascript: later, so it is removed', () => {
    for (const el of ['<animate attributeName="href" to="javascript:alert(1)"/>', '<set attributeName="href" to="javascript:alert(1)"/>', '<animateTransform attributeName="transform" type="rotate" from="0" to="1"/>', '<animateMotion path="M0 0"/>']) {
      const r = clean(`<svg ${NS}><a><circle r="1">${el}</circle></a></svg>`);
      assert.equal(r.buffer.toString(), `<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>`, el);
      assert.ok(r.removed.includes('an animation'));
    }
  });

  test('CSS: an outside address, @import, @font-face, an escape, a script, behaviour: the style goes (an element), or the attribute goes', () => {
    for (const css of [
      '@import url(https://evil.example/x.css);',
      '@import "https://evil.example/x.css";',
      '.a{fill:url(https://evil.example/x.svg#a)}',
      '.a{background:url("//evil.example/x")}',
      '.a{background:url(data:image/svg+xml;base64,AAAA)}',
      '@font-face{font-family:x;src:url(https://evil.example/x.woff)}',
      '.a{fill:u\\72l(https://evil.example/x)}',
      '.a{width:expression(alert(1))}',
      '.a{behavior:url(x.htc)}',
      '.a{-moz-binding:url(x.xml#a)}',
      '.a{background:url(javascript:alert(1))}',
      '.a{background:image-set("https://evil.example/x" 1x)}',
      '.a{fill:url( #ok ) url(https://evil.example/x)}',
    ]) {
      const t = out(`<svg ${NS}><style>${css}</style><path class="a" d="M0 0"/></svg>`);
      invariant(t);
      assert.ok(!/<style/.test(t), `the style element goes: ${css}`);
    }
    for (const style of ['fill:url(https://evil.example/x)', 'background:url(javascript:alert(1))', 'width:expression(alert(1))', '@import url(x)']) {
      const t = out(`<svg ${NS}><path d="M0 0" style="${style}"/></svg>`);
      invariant(t);
      assert.ok(!/style=/.test(t), style);
    }
    assert.ok(out(`<svg ${NS}><path d="M0 0" style="fill:url(#g);stroke:red"/></svg>`).includes('style="fill:url(#g);stroke:red"'));
  });

  test('values: url() that leaves the file, a script address, data: that is not a picture; the attribute goes', () => {
    for (const [attr, v] of [['fill', 'url(https://evil.example/x#a)'], ['filter', 'url(//evil.example/f.svg#x)'], ['clip-path', "url('http://evil.example/c')"], ['mask', 'url(data:image/svg+xml,&lt;svg/&gt;)'], ['fill', 'javascript:alert(1)'], ['stroke', 'data:text/html;base64,AAAA']]) {
      const t = out(`<svg ${NS}><path d="M0 0" ${attr}="${v.replace(/"/g, '&quot;')}"/></svg>`);
      invariant(t);
      assert.ok(!t.includes(`${attr}=`), `${attr}=${v}`);
    }
    assert.ok(out(`<svg ${NS}><path d="M0 0" fill="url(#a)" filter="url( '#b' )"/></svg>`).includes('fill="url(#a)"'));
  });

  test('outside pictures and fonts: an image with an outside address, feImage, a font, an object, an embed, a video', () => {
    const t = out(`<svg ${NS}><image href="https://evil.example/pixel.gif" width="1" height="1"/><filter id="f"><feImage href="https://evil.example/x.png"/><feGaussianBlur stdDeviation="2"/></filter><font/><object data="x"/><embed src="x"/><video src="x"/><audio src="x"/></svg>`);
    assert.equal(t, `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f"><feGaussianBlur stdDeviation="2"/></filter></svg>`);
  });

  test('editor metadata and other namespaces are removed, with their content; attributes from them too', () => {
    const t = out(`<svg ${NS} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" inkscape:version="1.0" sodipodi:docname="x.svg"><sodipodi:namedview/><metadata><rdf:RDF/></metadata><path d="M0 0" inkscape:label="x"/></svg>`);
    assert.equal(t, `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>`);
  });

  test('attributes and elements not on the list are dropped, not guessed at (xml:base, is, srcdoc, formaction, a made-up one)', () => {
    const t = out(`<svg ${NS} xml:base="https://evil.example/" is="x" srcdoc="&lt;script&gt;"><path d="M0 0" formaction="x" ping="x" referrerpolicy="x" crossorigin="x" target="_top" made-up="1" style=""/></svg>`);
    assert.equal(t, `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>`);
  });

  test('the output is made from the tree: a tricky name, quote or "<" in text or a value cannot break out', () => {
    const t = out(`<svg ${NS}><text>&lt;/text>&lt;script&gt;alert(1)&lt;/script&gt;</text><path d="M0 0" id='a"onload="x'/></svg>`);
    invariant(t);
    assert.ok(t.includes('&lt;/text&gt;&lt;script&gt;'), t);
    assert.ok(t.includes('id="a&quot;onload=&quot;x"'), t);
  });
});

describe('markup that tries to close a style and open a script', () => {
  test('the XML structure decides: the style stays a style, the script is removed', () => {
    const t = out(`<svg ${NS}><style>.a{color:red}</style><script>alert(1)</script><style>.b{color:blue}</style></svg>`);
    invariant(t);
    assert.match(t, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" id="(ms-[0-9a-f]{8})"><style>#\1 \.a\{color:red\}<\/style><style>#\1 \.b\{color:blue\}<\/style><\/svg>$/);
    // a "<" inside CSS cannot be written in XML at all (it would be &lt;), and CSS with one is refused as a style
    assert.ok(!out(`<svg ${NS}><style>.a{content:"&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;"}</style></svg>`).includes('<style'));
  });
});

describe('what is refused outright, in plain words', () => {
  test('entities: a DOCTYPE with its own (the billion-laughs and external-entity tricks), or an entity that is not defined', () => {
    refused(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]><svg ${NS}><text>&b;</text></svg>`, /its own entities/);
    refused(`<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg ${NS}><text>&xxe;</text></svg>`, /its own entities/);
    refused(`<svg ${NS}><text>&nbsp;&copy;</text></svg>`, /entity \(&nbsp;;?\)|entity/);
  });

  test('not UTF-8, a control character, not XML, not well-formed, not an svg, nothing to draw, more than one root', () => {
    assert.throws(() => cleanSvg(Buffer.from([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe, 0x3e])), (e) => e.status === 415 && /UTF-8/.test(e.message));
    refused(`<svg ${NS}>\u0000</svg>`, /control characters/);
    refused('', /holds no <svg>/);
    refused('hello', /holds no <svg>|outside/);
    refused(`<svg ${NS}><g></svg>`, /does not match/);
    refused(`<svg ${NS}><g>`, /not closed/);
    refused(`<html xmlns="http://www.w3.org/1999/xhtml"><body>hi</body></html>`, /main element is not <svg>/);
    refused(`<svg ${NS}/><svg ${NS}/>`, /more than one root/);
    refused(`<svg ${NS} a="1" a="2"/>`, /given twice/);
    refused(`<svg ${NS} a=1/>`, /name="value"/);
    refused(`<svg ${NS} a="<"/>`, /holds a </);
    refused(`<svg ${NS}><!-- open`, /comment is not closed/);
    refused(`<svg ${NS}/>junk`, /text outside/);
    refused(`<foreignObject xmlns="http://www.w3.org/1999/xhtml"/>`, /main element is not <svg>/);
  });

  test('too complex: nested over 64 deep, over 50 000 elements, over 64 attributes on one element', () => {
    refused(`<svg ${NS}>${'<g>'.repeat(70)}${'</g>'.repeat(70)}</svg>`, /nested more than 64/);
    refused(`<svg ${NS}>${'<g/>'.repeat(50_001)}</svg>`, /more than 50000 elements/);
    refused(`<svg ${NS} ${Array.from({ length: 70 }, (_, i) => `a${i}="1"`).join(' ')}/>`, /more than 64 attributes/);
  });

  test('a big, plain file is read in good time (the reader never copies the rest of the file at each tag)', () => {
    const body = Array.from({ length: 30_000 }, (_, i) => `<path id="p${i}" d="M${i} 0L1 1" fill="#abcdef"/>`).join('');
    const t0 = Date.now();
    const r = clean(`<svg ${NS}>${body}</svg>`);
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
    assert.equal(r.removed.length, 0);
  });
});

describe('the checks are linear: a hostile file cannot hold the server', () => {
  const time = (fn) => {
    const t0 = process.hrtime.bigint();
    let result;
    try {
      result = fn();
    } catch (e) {
      result = e;
    }
    return { ms: Number(process.hrtime.bigint() - t0) / 1e6, result };
  };
  const SLOW = 500;

  test('threat: url( that never closes, in a style element, a style attribute or any value, at 60 KB (under the caps) and at 5 MB (over them)', () => {
    for (const unit of ['url(', 'url("', "url('", 'url(url(url(', 'url( "a" url( "b" ', 'url(()))((url(', '/*url(', 'URL(\t', 'url(#a) url(']) {
      for (const size of [60_000, 5_000_000]) {
        const bomb = unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
        for (const [what, svg] of [
          ['a style element', `<svg ${NS}><style>${bomb}</style></svg>`],
          ['a style attribute', `<svg ${NS}><path d="M0 0" style="${bomb.replace(/"/g, '&quot;')}"/></svg>`],
          ['a fill', `<svg ${NS}><path d="M0 0" fill="${bomb.replace(/"/g, '&quot;')}"/></svg>`],
          ['path data', `<svg ${NS}><path d="${bomb.replace(/"/g, '&quot;')}"/></svg>`],
        ]) {
          const { ms } = time(() => clean(svg));
          assert.ok(ms < SLOW, `${what}, ${unit.slice(0, 8)} x ${size}: ${Math.round(ms)} ms`);
        }
      }
    }
  });

  test('threat: 80 elements each carrying a 60 KB hostile style: a whole file of them is still read in good time', () => {
    const bomb = 'url('.repeat(15_000);
    const svg = `<svg ${NS}>${Array.from({ length: 80 }, () => `<path d="M0 0" style="${bomb}"/>`).join('')}</svg>`;
    const { ms, result } = time(() => clean(svg));
    assert.ok(ms < 1000, `${Math.round(ms)} ms`);
    assert.ok(!(result instanceof Error), result?.message);
    assert.ok(!result.buffer.toString().includes('style='), 'every one of them removed');
  });

  test('threat: unclosed comments and braces in CSS, and a deep @media, are not slow either', () => {
    for (const css of ['/*'.repeat(30_000), '{'.repeat(30_000), '@media x{'.repeat(7000), `${'a{'.repeat(15_000)}`, '.a{b:c}'.repeat(8000)]) {
      const { ms } = time(() => clean(`<svg ${NS}><style>${css}</style></svg>`));
      assert.ok(ms < SLOW, `${css.slice(0, 12)}: ${Math.round(ms)} ms`);
    }
  });

  test('threat: a style or an attribute value over 64 KB is refused in words (path data and points may be long)', () => {
    assert.throws(() => clean(`<svg ${NS}><style>.a{fill:red}${' '.repeat(70_000)}</style></svg>`), (e) => e.status === 415 && /longer than 64 KB/.test(e.message));
    assert.throws(() => clean(`<svg ${NS}><path d="M0 0" fill="${'x'.repeat(70_000)}"/></svg>`), (e) => e.status === 415 && /longer than 64 KB/.test(e.message));
    assert.equal(clean(`<svg ${NS}><path d="M0 0${' L1 1'.repeat(30_000)}"/></svg>`).removed.length, 0, 'long path data is fine');
  });
});

describe('every pattern this branch adds, against input built to make it slow', () => {
  const SLOW = 500;
  const ms = (fn) => {
    const t0 = process.hrtime.bigint();
    try {
      fn();
    } catch {
      // a refusal is fine: only the time matters here
    }
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };

  test('SVG: a width or height of 60 000 digits and then a letter, a viewBox of separators, ids and hrefs of one character repeated', () => {
    for (const v of ['1'.repeat(60_000) + 'x', '1.'.repeat(30_000) + 'x', ' '.repeat(60_000) + 'x', '9'.repeat(60_000), '1' + ' '.repeat(60_000) + 'x', '1' + '\t'.repeat(60_000) + 'px x', ' '.repeat(30_000) + '1' + ' '.repeat(30_000) + 'x']) assert.ok(ms(() => clean(`<svg ${NS} width="${v}" height="${v}"/>`)) < SLOW, v.slice(0, 5));
    assert.ok(ms(() => clean(`<svg ${NS} viewBox="${', '.repeat(30_000)}"/>`)) < SLOW);
    assert.ok(ms(() => clean(`<svg ${NS}><use href="#${'a'.repeat(60_000)} "/><use href="${' '.repeat(60_000)}#a"/></svg>`)) < SLOW);
    assert.ok(ms(() => clean(`<svg ${NS}><path d="M0 0" fill="${'url(#a)'.repeat(8000)}"/></svg>`)) < SLOW);
  });

  test('SVG: selectors and values with many quotes, brackets, spaces and commas', () => {
    for (const css of ['[a="'.repeat(15_000), "a['".repeat(15_000), 'a['.repeat(30_000), `${'a '.repeat(30_000)}{x:y}`, `${'a,'.repeat(30_000)}b{x:y}`, `${'a[x="y"] '.repeat(6000)}{x:y}`, `${'.a '.repeat(15_000)}{}`, '@media a'.repeat(7000), `a{${'x:"y";'.repeat(8000)}}`, `a{x:"${'}'.repeat(60_000)}`]) assert.ok(ms(() => clean(`<svg ${NS}><style>${css}</style></svg>`)) < SLOW, css.slice(0, 12));
    assert.ok(ms(() => clean(`<svg ${NS} style="${'position:fixed;'.repeat(4000)}${';'.repeat(4000)}"/>`)) < SLOW);
  });
});

describe('what a drawing may do to the page it is put in', () => {
  // the scope is an id the server makes (ms- and 8 hex digits): these tests read it as "logo"
  const asLogo = (t) => t.replace(/ms-[0-9a-f]{8}/g, 'logo');
  test('threat: <style> rules are kept only behind the picture\'s own id, so inline in a page they cannot restyle it', () => {
    const raw = out(`<svg ${NS} id="logo"><style>svg{position:fixed;inset:0} body{display:none} .a, #b path{fill:red} @media (min-width:1px){html{color:red} .c{fill:blue}} @keyframes k{from{opacity:0}to{opacity:1}}</style></svg>`);
    const t = asLogo(raw);
    invariant(t);
    const css = /<style>(.*)<\/style>/.exec(t)[1];
    assert.equal(css, '#logo svg{position:fixed;inset:0}#logo body{display:none}#logo .a,#logo #b path{fill:red}@media (min-width:1px){#logo html{color:red}#logo .c{fill:blue}}@keyframes logo-k{from{opacity:0}to{opacity:1}}');
    // every selector starts with the id (a bare svg, body or * cannot reach out)
    for (const sel of css.replace(/@keyframes[^{]*\{.*?\}\}/, '').matchAll(/(?:^|[}{])([^{}@]+)\{/g)) for (const part of sel[1].split(',')) assert.ok(part.trim().startsWith('#logo'), part);
    assert.equal(out(raw), raw, 'cleaning it again changes nothing');
  });

  test('threat: the scope is never the file\'s own id, so an SVG with id="main" cannot restyle the page\'s <main id="main">', () => {
    const t = out(`<svg ${NS} id="main"><style>p{display:none} button{visibility:hidden} #main .a{fill:red}</style><path class="a" d="M0 0"/></svg>`);
    invariant(t);
    const id = /<svg[^>]* id="(ms-[0-9a-f]{8})"/.exec(t)?.[1];
    assert.ok(id, t);
    assert.ok(!t.includes('id="main"') && !t.includes('#main'), t);
    // rules the file wrote behind its own id follow it to the new one
    assert.equal(/<style>(.*)<\/style>/.exec(t)[1], `#${id} p{display:none}#${id} button{visibility:hidden}#${id} .a{fill:red}`);
    // an id a page might use for its keyframes' prefix is no shortcut: "fade-in" in a picture with id="fade" is renamed
    const k = out(`<svg ${NS} id="fade"><style>@keyframes fade-in{from{opacity:1}to{opacity:0}}</style></svg>`);
    assert.match(k, /@keyframes ms-[0-9a-f]{8}-fade-in\{/);
  });

  test('threat: a brace or comma inside quotes does not end a rule, and a combinator never reaches the page\'s own elements', () => {
    const rest = (svg) => {
      const r = clean(svg);
      const t = asLogo(r.buffer.toString('utf8'));
      invariant(t);
      return { css: /<style>(.*?)<\/style>/.exec(t)?.[1] ?? '', removed: r.removed, t };
    };
    // every rule that is kept starts with the picture's id; none of these gets "body" out
    const hostile = [
      'a[x="{"], body{background:red}}',
      'a[x="}"]{fill:red} body{background:red}',
      '@media (min-width:1px){a[x="{"], body{background:red}}',
      "a[x='{'], body{background:red}",
      'a[x="a,b"]{fill:red}',
      '~ *{display:none}',
      '+ p{display:none}',
      '.a ~ *{display:none}',
      '.a + p{display:none}',
      '.a > body{display:none}',
      'a:hover, body{background:red}',
      'a:is(.b, body){fill:red}',
      'a[x="y]{fill:red} body{background:red}',
      'a{content:"}\n} body{background:red} b{c:d}',
      '#logo{position:fixed;inset:0}',
      '*{position:fixed}',
    ];
    for (const css of hostile) {
      const { css: kept, t } = rest(`<svg ${NS} id="logo"><style>${css}</style></svg>`);
      // reading what is left the way a browser does (strings skipped), every rule's selector starts with the id
      const bare = kept.replace(/"[^"]*"|'[^']*'/g, '""');
      for (const rule of bare.matchAll(/(?:^|[}{])\s*([^{}]+)\{/g)) {
        const sel = rule[1].trim();
        if (/^@(media|-webkit-keyframes|keyframes)\b/i.test(sel) || /^(from|to|\d+%)/.test(sel)) continue;
        for (const one of sel.split(',')) assert.ok(one.trim().startsWith('#logo '), `${css} -> ${t}`);
      }
      assert.ok(!/(^|[}{,]\s*)body\s*\{/.test(bare), `${css} -> ${kept}`);
    }
    // plain things are kept: tag, class, id, [attribute] with quotes, descendant spaces
    assert.equal(rest(`<svg ${NS} id="logo"><style>g .a, #b path[fill="red"]{fill:blue}</style></svg>`).css, '#logo g .a,#logo #b path[fill="red"]{fill:blue}');
    // what could not be kept is said
    assert.deepEqual(rest(`<svg ${NS} id="logo"><style>.a > b{fill:red}</style></svg>`).removed, ['style rules that reach outside the picture']);
  });

  test('threat: the picture\'s own style cannot position it over the page (position, z-index, inset, top/left…); inner shapes may carry any plain style', () => {
    const t = out(`<svg ${NS} style="position:fixed;z-index:9999;inset:0;top:0;left:0;width:100%;height:100%;fill:red"><path d="M0 0" style="position:absolute;fill:blue"/></svg>`);
    assert.ok(t.includes('style="fill:red"'), t);
    assert.deepEqual(clean(`<svg ${NS} style="position:fixed"/>`).removed, ['position rules on the picture itself']);
    assert.equal(out(`<svg ${NS} style="POSITION : fixed ; Z-Index:1"/>`), `<svg xmlns="http://www.w3.org/2000/svg"/>`);
  });

  test('threat: keyframe names are page-wide, so the picture\'s own get its id in front, and its animations follow', () => {
    const t = asLogo(out(`<svg ${NS} id="logo"><style>@keyframes fadeIn{from{opacity:1}to{opacity:0}} @-webkit-keyframes spin{to{transform:rotate(1turn)}} .a{animation: fadeIn 1s ease, spin 2s} .b{animation-name:spin}</style><path class="a" d="M0 0" style="animation-name: fadeIn"/></svg>`));
    invariant(t);
    assert.ok(t.includes('@keyframes logo-fadeIn{'), t);
    assert.ok(t.includes('@-webkit-keyframes logo-spin{'), t);
    assert.ok(!/@keyframes fadeIn\b/.test(t), 'the page\'s own fadeIn is never redefined');
    assert.ok(t.includes('animation: logo-fadeIn 1s ease, logo-spin 2s'), t);
    assert.ok(t.includes('animation-name:logo-spin'), t);
    assert.ok(t.includes('style="animation-name: logo-fadeIn"'), t);
    // a page animation the picture only names (it defines none of that name) is left as it is: it can only move the picture's own shapes
    assert.ok(out(`<svg ${NS} id="logo"><style>@keyframes a{to{opacity:0}} .x{animation:pulse 1s}</style></svg>`).includes('animation:pulse 1s'));
  });

  test('threat: the picture\'s own box cannot be moved or scaled over the page by transform, translate, scale, a negative margin or an animation, by style or by attribute', () => {
    const t = out(`<svg ${NS} width="40" height="40" transform="translate(400,300) scale(40)" style="transform: translate(400px,300px) scale(40); translate: 10px; scale: 40; rotate: 1deg; margin: -400px; animation: k 1s; overflow: visible; fill: red"><g transform="rotate(10)"><path d="M0 0"/></g></svg>`);
    assert.ok(!/<svg[^>]*transform=/.test(t), t);
    assert.ok(t.includes('style="fill: red"') || t.includes('style="fill:red"'), t);
    assert.ok(t.includes('<g transform="rotate(10)">'), 'shapes inside may still be transformed: the picture clips them');
    assert.ok(clean(`<svg ${NS} transform="scale(40)"/>`).removed.includes('position rules on the picture itself'));
  });

  test('threat: in a fixed header the picture cannot fill the screen: no width or height in its style, no overflow="visible" on it', () => {
    const t = out(`<svg ${NS} width="40" height="40" overflow="visible" style="width:100vw;height:100vh;min-width:100vw;max-height:none;display:block;overflow:visible"><rect x="-5000" y="-5000" width="10000" height="10000"/><svg overflow="visible"/></svg>`);
    assert.ok(t.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" style="display:block">'), t);
    assert.ok(t.includes('<svg overflow="visible"/>'), 'a nested <svg> may overflow: the outer one clips it');
  });

  test('threat: the outer <svg> keeps only an allow-list of attributes, so a filter larger than the picture cannot paint over the page', () => {
    const r = clean(`<svg ${NS} width="40" height="40" viewBox="0 0 40 40" role="img" aria-label="Logo" fill="red" filter="url(#f)" mask="url(#f)" clip-path="url(#f)"><defs><filter id="f" x="-50" y="-50" width="100" height="100"><feFlood flood-color="red"/></filter></defs><g filter="url(#f)"><path d="M0 0"/></g></svg>`);
    const t = r.buffer.toString('utf8');
    assert.ok(t.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" role="img" aria-label="Logo" fill="red">'), t);
    assert.ok(t.includes('<g filter="url(#f)">'), 'a filter inside is clipped by the picture');
    assert.ok(r.removed.includes('effects on the picture itself that reach past its box'), r.removed.join());
  });

  test('a rule whose selector is not plain is dropped, and said; a picture with no id gets one from its content', () => {
    const r = clean(`<svg ${NS}><style>.a:is(.b,.c){fill:red} .ok{fill:blue}</style></svg>`);
    assert.deepEqual(r.removed, ['style rules that reach outside the picture']);
    assert.match(r.buffer.toString(), /^<svg xmlns="[^"]+" id="ms-[0-9a-f]{8}"><style>#ms-[0-9a-f]{8} \.ok\{fill:blue\}<\/style><\/svg>$/);
  });

  test('threat: <use> bombs: a symbol that uses a symbol that uses a symbol, ten times each, is refused; so is a drawing that uses itself', () => {
    const levels = 8;
    const defs = Array.from({ length: levels }, (_, i) => `<symbol id="s${i + 1}">${i === 0 ? '<path d="M0 0"/>' : Array.from({ length: 10 }, () => `<use href="#s${i}"/>`).join('')}</symbol>`).join('');
    assert.throws(() => clean(`<svg ${NS}><defs>${defs}</defs><use href="#s${levels}"/></svg>`), (e) => e.status === 415 && /copies of its own shapes/.test(e.message));
    assert.throws(() => clean(`<svg ${NS}><symbol id="a"><use href="#b"/></symbol><symbol id="b"><use href="#a"/></symbol><use href="#a"/></svg>`), (e) => e.status === 415 && /uses itself/.test(e.message));
    assert.throws(() => clean(`<svg ${NS}><g id="g"><use href="#g"/></g></svg>`), (e) => e.status === 415);
    // a normal logo that reuses a symbol a few times is fine
    assert.equal(clean(`<svg ${NS}><symbol id="d"><circle r="1"/></symbol>${'<use href="#d"/>'.repeat(200)}</svg>`).removed.length, 0);
    // a chain of shapes that use shapes: fine at 100 deep, refused in words long before it could blow the stack
    const chain = (n) => Array.from({ length: n }, (_, i) => `<symbol id="c${i}">${i ? `<use href="#c${i - 1}"/>` : '<path d="M0 0"/>'}</symbol>`).join('');
    assert.doesNotThrow(() => clean(`<svg ${NS}>${chain(100)}<use href="#c99"/></svg>`));
    assert.throws(() => clean(`<svg ${NS}>${chain(4000)}<use href="#c3999"/></svg>`), (e) => e.status === 415 && /deep/.test(e.message));
    // a pattern or a paint that uses what uses it, or a bomb reached through a fill, is counted too
    const bomb = Array.from({ length: 8 }, (_, i) => `<symbol id="b${i + 1}">${i === 0 ? '<path d="M0 0"/>' : Array.from({ length: 10 }, () => `<use href="#b${i}"/>`).join('')}</symbol>`).join('');
    assert.throws(() => clean(`<svg ${NS}><defs>${bomb}<pattern id="p"><use href="#b8"/></pattern></defs><rect fill="url(#p)"/></svg>`), (e) => e.status === 415);
    // what is only defined is not drawn: a defs full of uses nobody names costs nothing
    assert.equal(clean(`<svg ${NS}><defs>${bomb}</defs><path d="M0 0"/></svg>`).removed.length, 0);
  });

  test('an element with both href and xlink:href comes out with one href, not two', () => {
    const t = out(`<svg ${NS} ${XL}><use href="#a" xlink:href="#b"/><use xlink:href="#b" href="#a"/></svg>`);
    assert.equal(t, `<svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/><use href="#b"/></svg>`);
    assert.ok(!/href="[^"]*"[^>]*href=/.test(t));
  });
});

describe('fuzz: whatever a file is made into, the answer is a refusal or a file that passes the invariant', () => {
  test('2000 seeded mutations of a logo and of a hostile file', () => {
    let seed = 20261207;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const HOSTILE = `<svg ${NS} ${XL} onload="alert(1)"><script>alert(1)</script><a xlink:href="javascript:alert(1)"><rect/></a><style>@import url(https://evil.example/x.css);.a{fill:url(https://evil.example/x)}</style><image href="https://evil.example/p.gif"/><use href="https://evil.example/x.svg#a"/><foreignObject><iframe src="https://evil.example"/></foreignObject><animate attributeName="href" to="javascript:alert(1)"/><path d="M0 0" fill="url(https://evil.example/x)" onclick="x()"/></svg>`;
    const bits = ['<', '>', '"', "'", '&', '&#x3c;', '&amp;', '</', '/>', '<![CDATA[', ']]>', '<!--', '-->', 'javascript:', ' on', 'url(', '@import', '\\', 'xlink:href=', 'href=', '<script>', '<svg>', ' ', '\n', '=', 'xmlns="http://www.w3.org/1999/xhtml"'];
    let passed = 0;
    let refusedN = 0;
    for (let n = 0; n < 2000; n++) {
      let s = pick([LOGO, HOSTILE]);
      for (let k = 0, m = 1 + Math.floor(rnd() * 4); k < m; k++) {
        const at = Math.floor(rnd() * s.length);
        const kind = rnd();
        if (kind < 0.4) s = s.slice(0, at) + pick(bits) + s.slice(at);
        else if (kind < 0.7) s = s.slice(0, at) + s.slice(at + 1 + Math.floor(rnd() * 8));
        else s = s.slice(0, at) + s.slice(Math.floor(rnd() * s.length), Math.floor(rnd() * s.length)) + s.slice(at);
      }
      let r;
      try {
        r = clean(s);
      } catch (e) {
        assert.equal(e.status, 415, `only a refusal, never a crash: ${e.stack}`);
        refusedN++;
        continue;
      }
      const t = r.buffer.toString('utf8');
      try {
        invariant(t);
        assert.equal(out(t), t, 'cleaning the result again changes nothing');
      } catch (e) {
        e.message += `\nINPUT: ${JSON.stringify(s)}\nOUTPUT: ${JSON.stringify(t)}`;
        throw e;
      }
      passed++;
    }
    assert.ok(passed > 100 && refusedN > 100, `both outcomes happen: ${passed} cleaned, ${refusedN} refused`);
  });
});
