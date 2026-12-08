// `markstage check tokens` (src/check-tokens.mjs): the three rules on a throwaway site with a three-layer token file
// (primitives, semantic colours, component tokens): no raw colour or size in a component, every var() defined, every
// colour in a component token a semantic colour or a color-mix() of one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { checkTokens, followChain, rawColours, rawSizes, regionsOf, sizeTest } from '../src/check-tokens.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-tokens-')));
const put = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const check = (options) => checkTokens({ root, tokens: 'src/styles/tokens.css', options });
const by = (r) => r.problems.map((p) => `${p.file}:${p.line} ${p.rule}`);

before(() => {
  put(
    'src/styles/tokens.css',
    `/* primitives */\n:root {\n  --blue-500: #2457f5;\n  --gray-100: #f4f5f7;\n  /* semantic */\n  --color-primary: var(--blue-500);\n  --color-surface: var(--gray-100);\n  --space-4: 1rem;\n  --radius: 8px;\n}\n`,
  );
  put(
    'src/components/Good.astro',
    `---\nconst x = 1;\n---\n<div class="card" style="--card-gap: var(--space-4)">hi</div>\n<style>\n  .card {\n    --card-bg: var(--color-surface);\n    --card-edge: color-mix(in srgb, var(--color-primary) 30%, transparent);\n    background: var(--card-bg);\n    border: 1px solid var(--card-edge);\n    padding: var(--space-4);\n    margin: 0;\n    border-radius: var(--radius);\n    color: var(--color-primary);\n    font-family: "Orange Sans", sans-serif;\n    content: "red 12px";\n    transition: opacity 0.2s ease;\n  }\n  a:hover { text-decoration: underline; }\n</style>\n`,
  );
  put(
    'src/components/Bad.astro',
    `<p style="color: #fff; margin: 14px">x</p>\n<style>\n  .btn {\n    --btn-bg: var(--blue-500);\n    --btn-fg: #ffffff;\n    --btn-border: color-mix(in srgb, var(--blue-500) 20%, white);\n    background: var(--btn-bg);\n    color: rgb(10 20 30);\n    border: 2px solid red;\n    padding: 12px 1.5rem;\n    box-shadow: 0 1px 2px var(--missing-shadow);\n    margin-top: var(--not-defined, 4px);\n    gap: calc(100% - 2rem);\n  }\n</style>\n`,
  );
  put('src/styles/page.css', `.page {\n  /* background: #123456; */\n  color: var(--color-primary);\n  width: 40rem;\n}\n`);
  put('src/scripts/theme.ts', `document.documentElement.style.setProperty('--set-by-script', '1');\n`);
  put('src/components/Script.astro', `<div class="x"></div>\n<style>\n  .x { width: var(--set-by-script); }\n</style>\n`);
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a colour is a literal, a function or (for a colour property) a name, never a word in a font name or a string', () => {
  assert.deepEqual(rawColours('color', '#fff'), ['#fff']);
  assert.deepEqual(rawColours('background', 'rgb(1 2 3) url(a.png)'), ['rgb()']);
  assert.deepEqual(rawColours('border', '2px solid red'), ['red']);
  assert.deepEqual(rawColours('color', 'var(--color-a)'), []);
  assert.deepEqual(rawColours('color', 'color-mix(in srgb, var(--color-a) 20%, transparent)'), []);
  assert.deepEqual(rawColours('color', 'color-mix(in srgb, var(--color-a) 20%, white)'), ['white']);
  assert.deepEqual(rawColours('font-family', '"Orange Sans", sans-serif'), []);
  assert.deepEqual(rawColours('content', '"#fff red"'), []);
  assert.deepEqual(rawColours('color', 'currentColor'), []);
  assert.deepEqual(rawColours('color', 'var(--c, #000)'), ['#000'], 'a fallback colour is typed in too');
});

test('a size is a length: zero and the hairline are allowed, a size in a string or url() is not a size', () => {
  const allow = ['0', '1px'];
  assert.deepEqual(rawSizes('12px 1.5rem', allow), ['12px', '1.5rem']);
  assert.deepEqual(rawSizes('0 1px 0px', allow), []);
  assert.deepEqual(rawSizes('calc(100% - 2rem)', allow), ['2rem']);
  assert.deepEqual(rawSizes('var(--space-4)', allow), []);
  assert.deepEqual(rawSizes('"12px" url(a-12px.png)', allow), []);
  assert.deepEqual(rawSizes('0.2s ease 60%', allow), []);
});

test('the style blocks and style attributes of a markup file are read, with their line numbers', () => {
  const r = regionsOf('A.astro', '---\nx\n---\n<p style="color: red">x</p>\n<style>\n.a { color: blue; }\n</style>\n');
  assert.equal(r.length, 2);
  assert.ok(r.some((x) => x.css.includes('color: blue') && x.line === 5));
  assert.ok(r.some((x) => x.css.includes('color: red') && x.line === 4));
  assert.deepEqual(regionsOf('a.tsx', '<div style="color:red" />'), []);
});

test('a site that follows the layers has no problem: the clean component and the token file itself', () => {
  const r = check({ include: ['src/components'], exclude: ['src/components/Bad.astro', 'src/components/Script.astro'] });
  assert.deepEqual(r.problems, []);
  assert.equal(r.tokens, 6);
});

test('raw colours and sizes in a component are named with the file and line', () => {
  const r = check({ include: ['src/components'], exclude: ['src/components/Good.astro', 'src/components/Script.astro'], sizes: true });
  const text = r.problems.map((p) => `${p.file}:${p.line} ${p.rule}: ${p.message}`).join('\n');
  assert.match(text, /Bad\.astro:1 raw: color: #fff is a colour typed in a component/);
  assert.match(text, /Bad\.astro:1 raw: margin: 14px is a size typed in a component/);
  assert.match(text, /Bad\.astro:8 raw: color: rgb\(\) is a colour/);
  assert.match(text, /Bad\.astro:9 raw: border: red is a colour/);
  assert.match(text, /Bad\.astro:9 raw: border: 2px is a size/);
  assert.match(text, /Bad\.astro:10 raw: padding: 12px, 1\.5rem is a size/);
  assert.match(text, /Bad\.astro:13 raw: gap: 2rem is a size/);
  assert.equal(r.problems.filter((p) => p.rule === 'raw').length, 9, text);
});

test('a component token must point at a semantic colour: a raw colour, a primitive, or a mix with a raw colour is named', () => {
  const r = check({ include: ['src/components'], exclude: ['src/components/Good.astro', 'src/components/Script.astro'] });
  const sem = r.problems.filter((p) => p.rule === 'semantic').map((p) => p.message);
  assert.equal(sem.length, 3);
  assert.match(sem[0], /--btn-bg points at --blue-500, which is not a semantic colour \(--color-…\)/);
  assert.match(sem[1], /--btn-fg is the colour #ffffff typed in a component/);
  assert.match(sem[2], /--btn-border is the colour white typed in a component/);
});

test('every var() must be defined (a stylesheet, the tokens, an inline style or a script); a fallback excuses one', () => {
  const r = check({ include: ['src'], exclude: ['src/components/Good.astro'] });
  const unknown = r.problems.filter((p) => p.rule === 'unknown');
  assert.deepEqual(unknown.map((p) => `${p.file}:${p.line}`), ['src/components/Bad.astro:11']);
  assert.match(unknown[0].message, /var\(--missing-shadow\)/);
  assert.equal(r.problems.some((p) => /--set-by-script/.test(p.message)), false, 'a script that sets a property defines it');
  assert.equal(r.problems.some((p) => /--not-defined/.test(p.message)), false, 'a fallback excuses it');
});

test('a plain stylesheet is checked too, with its comments ignored; sizes can be switched off and a hairline widened', () => {
  const css = check({ include: ['src/styles'] });
  assert.deepEqual(by(css), [], 'a layout width is not checked by default');
  assert.deepEqual(by(check({ include: ['src/styles'], sizes: true })), ['src/styles/page.css:4 raw']);
  assert.deepEqual(by(check({ include: ['src/styles'], sizes: false })), []);
  assert.deepEqual(by(check({ include: ['src/styles'], allow: ['0', '1px', '40rem'] })), []);
});

test('with the semantic rule off, a component token may point at any colour token, but a raw colour is still named', () => {
  const r = check({ include: ['src/components'], exclude: ['src/components/Good.astro', 'src/components/Script.astro'], semantic: false });
  assert.equal(r.problems.filter((p) => p.rule === 'semantic').length, 0);
  const raw = r.problems.filter((p) => p.rule === 'raw' && /^--btn/.test(p.message));
  assert.deepEqual(raw.map((p) => p.message.split(':')[0]), ['--btn-fg', '--btn-border']);
});

test('files named as token layers are not checked for raw values, and a missing tokens file is said so', () => {
  put('src/styles/theme-dark.css', `:root { --color-surface: #101010; }\n`);
  assert.ok(check({ include: ['src/styles'] }).problems.some((p) => p.file === 'src/styles/theme-dark.css' && p.rule === 'semantic'));
  assert.equal(check({ include: ['src/styles'], tokens: ['src/styles/theme-dark.css'] }).problems.some((p) => p.file === 'src/styles/theme-dark.css'), false);
  const none = checkTokens({ root, tokens: 'src/nope.css', options: { include: [] } });
  assert.match(none.problems[0].message, /tokens file src\/nope\.css does not exist/);
});

test('the command reads design from markstage.config, prints file:line, returns 1 on a problem, 0 when clean, 2 without a config', async () => {
  const { runCheckTokens, tokenSettings } = await import('../src/check-tokens-cli.mjs');
  assert.equal(tokenSettings(undefined), null);
  assert.equal(tokenSettings({ customCss: 'x.css' }), null);
  assert.deepEqual(tokenSettings({ tokens: 'src/styles/tokens.css', check: { exclude: ['src/legacy'], sizes: false, semantic: '--c-' } }), { tokens: 'src/styles/tokens.css', options: { exclude: ['src/legacy'], sizes: false, semantic: '--c-' } });
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { nope: 1 } }), /design\.check\.nope is not a setting/);
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { include: 'src' } }), /must be a list/);
  assert.deepEqual(tokenSettings({ tokens: 'a.css', check: { semantic: false } }).options, { semantic: false });
  const site = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-tokens-cli-')));
  try {
    const lines = [];
    const run = (args) => runCheckTokens(['--root', site, ...args], { out: (s) => lines.push(s), err: (s) => lines.push(`ERR ${s}`) });
    assert.equal(await run([]), 2);
    assert.match(lines.pop(), /No markstage\.config/);
    fs.mkdirSync(path.join(site, 'src/styles'), { recursive: true });
    fs.writeFileSync(path.join(site, 'markstage.config.mjs'), 'export default { collections: [] };\n');
    assert.equal(await run([]), 0);
    assert.match(lines.pop(), /no design\.tokens/);
    fs.writeFileSync(path.join(site, 'markstage.config.mjs'), "export default { collections: [], design: { tokens: 'src/styles/tokens.css' } };\n");
    fs.writeFileSync(path.join(site, 'src/styles/tokens.css'), ':root { --color-primary: #2457f5; --space-4: 1rem; }\n');
    fs.writeFileSync(path.join(site, 'src/styles/app.css'), '.a { color: var(--color-primary); padding: var(--space-4); }\n');
    lines.length = 0;
    assert.equal(await run([]), 0);
    assert.match(lines[0], /1 file checked against 2 tokens in src\/styles\/tokens\.css: every colour and size comes from a token\./);
    fs.writeFileSync(path.join(site, 'src/styles/app.css'), '.a {\n  color: #fff;\n}\n');
    lines.length = 0;
    assert.equal(await run([]), 1);
    assert.match(lines[0], /^src\/styles\/app\.css:2  raw  color: #fff is a colour typed in a component/);
    assert.match(lines.at(-1), /1 problem in 1 file checked/);
    lines.length = 0;
    assert.equal(await run(['--json']), 1);
    assert.deepEqual(JSON.parse(lines[0]).problems.map((p) => [p.file, p.line, p.rule]), [['src/styles/app.css', 2, 'raw']]);
  } finally {
    fs.rmSync(site, { recursive: true, force: true });
  }
});

/** A throwaway site of its own: the tokens file and a component or two, then the check on it. */
const withSite = (files, options, fn) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-tokens-own-')));
  try {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
    return fn(checkTokens({ root: dir, tokens: 'src/styles/tokens.css', options }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const THEME = `:root {
  /* base tokens: raw values are what they are for */
  --blue-500: #2457f5;
  --color-primary: var(--blue-500);
  --color-surface: #f4f5f7;
  /* component tokens */
  --card-bg: var(--color-surface);
  --card-edge: #abcdef;
  --card-glow: rgb(10 20 30 / 0.4);
  --card-ring: color-mix(in srgb, var(--color-primary) 30%, transparent);
  --card-raw: var(--blue-500);
  --btn-pad: 12px;
}
`;

test('a component token in the tokens file must point at a semantic colour: a raw colour, rgb() or a primitive is named', () => {
  withSite({ 'src/styles/tokens.css': THEME }, { include: [], componentTokens: ['--card-'] }, (r) => {
    assert.deepEqual(by(r), ['src/styles/tokens.css:8 semantic', 'src/styles/tokens.css:9 semantic', 'src/styles/tokens.css:11 semantic']);
    assert.match(r.problems[0].message, /--card-edge is the colour #abcdef typed in a component/);
    assert.match(r.problems[1].message, /--card-glow is the colour rgb\(\) typed in a component/);
    assert.match(r.problems[2].message, /--card-raw points at --blue-500, which is not a semantic colour/);
    assert.equal(r.tokens, 9);
  });
  // without the setting, the tokens file is left alone: base tokens may hold raw values
  withSite({ 'src/styles/tokens.css': THEME }, { include: [] }, (r) => assert.deepEqual(r.problems, []));
  // a prefix names tokens only: --card-* is not one when --btn- is named
  withSite({ 'src/styles/tokens.css': THEME }, { include: [], componentTokens: ['--btn-'], sizes: true }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:12 raw']));
  // with the semantic rule off a raw colour in a component token is still raw
  withSite({ 'src/styles/tokens.css': THEME }, { include: [], componentTokens: ['--card-'], semantic: false }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:8 raw', 'src/styles/tokens.css:9 raw']));
});

test('a section of the tokens file can be marked as component tokens with a comment instead of a prefix list', () => {
  const css = ':root {\n  --blue: #2457f5;\n  --color-a: var(--blue);\n  /* markstage:component-tokens */\n  --card-edge: #abcdef;\n  --tile-edge: red;\n  /* markstage:base-tokens */\n  --raw-again: #123456;\n}\n';
  withSite({ 'src/styles/tokens.css': css }, { include: [] }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:5 semantic', 'src/styles/tokens.css:6 semantic']));
});

test('a block of base tokens after the component-tokens marker: marked per block, the section goes on after it', () => {
  const css = [
    ':root {',
    '  --blue: #2457f5;',
    '  --color-a: var(--blue);',
    '}',
    '/* markstage:component-tokens */',
    '.card { --card-edge: #abcdef; }',
    '/* markstage:base-block */',
    '[data-theme="dark"] {',
    '  --color-a: #0a0a0a;',
    '  --color-b: rgb(1 2 3);',
    '}',
    '@media (prefers-color-scheme: dark) {',
    '  /* markstage:base-block */',
    '  :root { --color-a: #111; --color-c: "{"; }',
    '  .tile { --tile-edge: red; }',
    '}',
    '.btn { --btn-bg: #fff; }',
    '',
  ].join('\n');
  withSite({ 'src/styles/tokens.css': css }, { include: [] }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:6 semantic', 'src/styles/tokens.css:15 semantic', 'src/styles/tokens.css:17 semantic']));
  // without the block markers, every token after the section marker is judged (as before)
  const before = css.replaceAll('/* markstage:base-block */', '/* a note */');
  withSite({ 'src/styles/tokens.css': before }, { include: [] }, (r) => assert.deepEqual(by(r).map((x) => x.split(':')[1].split(' ')[0]), ['6', '9', '10', '14', '15', '17']));
  // a prefix list still names a component token wherever it is
  withSite({ 'src/styles/tokens.css': css }, { include: [], componentTokens: ['--color-b'] }, (r) => assert.ok(by(r).includes('src/styles/tokens.css:10 raw') || by(r).includes('src/styles/tokens.css:10 semantic'), by(r).join()));
});

test('base blocks: finding them is linear on hostile input', () => {
  const big = `/* markstage:component-tokens */\n${'/* markstage:base-block */{'.repeat(20000)}${'}'.repeat(20000)}\n${'/*'.repeat(20000)}`;
  const t = Date.now();
  withSite({ 'src/styles/tokens.css': big }, { include: [] }, () => {});
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test('base lines: a trailing markstage:base comment keeps one declaration out of a component-tokens section', () => {
  const css = [
    ':root {',
    '  --blue: #2457f5;',
    '  --color-a: var(--blue);',
    '  /* markstage:component-tokens */',
    '  --card-edge: #abcdef;',
    '  --card-ink: #111; /* markstage:base */',
    '  --card-line: var(--blue);/*markstage: base*/',
    '  --card-raw: red; /* markstage:base-tokens later */',
    '  --tile-edge: var(--blue);',
    '}',
    '',
  ].join('\n');
  withSite({ 'src/styles/tokens.css': css }, { include: [] }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:5 semantic', 'src/styles/tokens.css:8 semantic', 'src/styles/tokens.css:9 semantic']));
  // the line marker wins over a componentTokens prefix too, and marks only its own line
  withSite({ 'src/styles/tokens.css': css.replace('/* markstage:component-tokens */', '/* note */') }, { include: [], componentTokens: ['--card-'] }, (r) => assert.deepEqual(by(r), ['src/styles/tokens.css:5 semantic', 'src/styles/tokens.css:8 semantic']));
  // without the markers, every line of the section is judged (as before)
  withSite({ 'src/styles/tokens.css': css.replace(/\/\*\s*markstage: ?base\s*\*\//g, '') }, { include: [] }, (r) => assert.equal(r.problems.length, 5));
});

test('semantic: a shadow or gradient token that holds a colour is not a colour; a colour used inside a shadow still is', () => {
  const tokens = `:root {
  --black-50: rgb(0 0 0 / 0.5);
  --color-ink: #111;
  --shadow-menu: 0 4px 12px rgb(0 0 0 / 0.1);
  --shadow-soft: var(--shadow-menu);
  --gradient-hero: linear-gradient(#fff, #000);
  --shadow-ink: 0 1px 2px var(--color-ink);
}
`;
  const comp = `.menu {
  --menu-shadow: var(--shadow-menu);
  --menu-soft: var(--shadow-soft);
  --menu-hero: var(--gradient-hero);
  --menu-ring: 0 0 0 1px var(--black-50);
  --menu-ink: var(--shadow-ink);
  --menu-fg: var(--black-50);
  box-shadow: var(--menu-shadow);
}
`;
  withSite({ 'src/styles/tokens.css': tokens, 'src/a.css': comp }, {}, (r) => {
    assert.deepEqual(r.problems.map((p) => `${p.line} ${p.rule}`), ['5 semantic', '7 semantic']);
    assert.match(r.problems[0].message, /--menu-ring points at --black-50, which is not a semantic colour/);
  });
  assert.equal(followChain('--shadow-menu', new Map([['--shadow-menu', '0 4px 12px rgb(0 0 0 / 0.1)']]), '--color-'), null);
  assert.equal(followChain('--x', new Map([['--x', 'rgb(0 0 0 / 0.1) !important']]), '--color-').kind, 'end');
});

test('sizes: a per-property setting checks typography, spacing, radius and shadows by default, and not layout', () => {
  const t = sizeTest(undefined);
  for (const p of ['font-size', 'line-height', 'letter-spacing', 'margin', 'margin-top', 'padding-inline', 'gap', 'border-radius', 'box-shadow', '--card-pad']) assert.equal(t(p), true, p);
  for (const p of ['width', 'max-width', 'min-height', 'top', 'left', 'inset', 'inset-inline', 'transform', 'translate', 'color']) assert.equal(t(p), false, p);
  assert.equal(sizeTest(true)('width'), true);
  assert.equal(sizeTest(false)('margin'), false);
  const own = sizeTest({ check: ['margin*', 'gap'], ignore: ['margin-left'] });
  assert.deepEqual(['margin', 'margin-top', 'margin-left', 'gap', 'padding'].map(own), [true, true, false, true, false]);
  assert.equal(sizeTest({ ignore: ['--*-w'] })('--card-w'), false, 'a list that is left out keeps its default');
  assert.equal(sizeTest({ ignore: ['--*-w'] })('padding'), true);
});

test('sizes: the default check flags a spacing, a font size and a shadow but lets layout widths, offsets and transforms through', () => {
  const css = '.a {\n  font-size: 14px;\n  letter-spacing: 0.5px;\n  padding: 12px;\n  border-radius: 6px;\n  box-shadow: 0 4px 8px var(--color-x);\n  width: 320px;\n  max-width: 40rem;\n  top: 12px;\n  inset: 0 8px;\n  transform: translate(10px, 4px);\n  translate: 3px;\n}\n';
  const files = { 'src/styles/tokens.css': ':root { --color-x: #000; }\n', 'src/a.css': css };
  withSite(files, {}, (r) => assert.deepEqual(r.problems.map((p) => p.message.split(':')[0]), ['font-size', 'letter-spacing', 'padding', 'border-radius', 'box-shadow']));
  withSite(files, { sizes: { check: ['padding*'], ignore: [] } }, (r) => assert.deepEqual(r.problems.map((p) => p.message.split(':')[0]), ['padding']));
  withSite(files, { sizes: true }, (r) => assert.equal(r.problems.length, 11));
});

test('semantic: a var() chain is followed to the semantic colour, with a depth limit and loop detection', () => {
  const tokens = `:root {
  --blue: #2457f5;
  --color-surface-grey: var(--blue);
  --tone-grey: var(--color-surface-grey);
  --tone-deep: var(--tone-grey);
  --tone-raw: #333;
  --tone-mid: var(--tone-raw);
  --loop-a: color-mix(in srgb, var(--loop-b) 50%, var(--color-surface-grey));
  --loop-b: var(--loop-a);
  --c1: var(--c2); --c2: var(--c3); --c3: var(--c4); --c4: var(--c5); --c5: var(--c6); --c6: var(--c7); --c7: var(--c8); --c8: var(--c9); --c9: var(--color-surface-grey);
}
`;
  const comp = `.t {
  --tech-bg: var(--tone-grey);
  --tech-deep: var(--tone-deep);
  --tech-mix: color-mix(in srgb, var(--tone-grey) 20%, var(--color-surface-grey));
  --tech-bad: var(--tone-mid);
  --tech-mixbad: color-mix(in srgb, var(--tone-grey) 20%, var(--tone-mid));
  --tech-loop: var(--loop-a);
  --tech-deepchain: var(--c1);
  --tech-undefined: var(--nothing-here);
}
`;
  withSite({ 'src/styles/tokens.css': tokens, 'src/a.css': comp }, {}, (r) => {
    assert.deepEqual(r.problems.map((p) => `${p.line} ${p.rule}`), ['5 semantic', '6 semantic', '7 semantic', '8 semantic', '9 unknown']);
    assert.match(r.problems[0].message, /--tech-bad points at --tone-mid, which leads \(--tone-mid → --tone-raw\) to #333, not to a semantic colour/);
    assert.match(r.problems[1].message, /--tech-mixbad mixes in --tone-mid, which leads/);
    assert.match(r.problems[2].message, /--tech-loop uses --loop-a, whose var\(\) chain loops \(--loop-a → --loop-b → --loop-a\)/);
    assert.match(r.problems[3].message, /--tech-deepchain uses --c1, whose var\(\) chain is longer than 8 steps/);
  });
  const defs = new Map([['--a', 'var(--b)'], ['--b', 'var(--color-x)'], ['--p', 'var(--q)'], ['--q', 'var(--p)']]);
  assert.equal(followChain('--a', defs, '--color-'), null);
  assert.equal(followChain('--color-x', defs, '--color-'), null);
  assert.equal(followChain('--p', defs, '--color-').kind, 'cycle');
});

test('the config accepts sizes as {check, ignore} and componentTokens, and refuses a wrong shape', async () => {
  const { tokenSettings } = await import('../src/check-tokens-cli.mjs');
  const sizes = { check: ['font-size', 'margin*'], ignore: ['width'] };
  assert.deepEqual(tokenSettings({ tokens: 'a.css', check: { sizes, componentTokens: ['--card-'] } }).options, { sizes, componentTokens: ['--card-'] });
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { sizes: 'yes' } }), /sizes must be true, false, or/);
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { sizes: { nope: [] } } }), /sizes\.nope is not a setting/);
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { sizes: { check: 'margin' } } }), /sizes\.check must be a list/);
  assert.throws(() => tokenSettings({ tokens: 'a.css', check: { componentTokens: ['card'] } }), /componentTokens must be a list of custom-property prefixes/);
});

test('a custom property defined twice in one block is named: the later one silently wins over the first', () => {
  const css = ':root {\n  --chip-pad: 0.5rem;\n  --color-a: #2457f5;\n  --chip-pad: 2rem;\n}\n.card {\n  --chip-pad: 1rem;\n}\n@media (min-width: 40rem) {\n  :root { --chip-pad: 1rem; }\n}\n';
  withSite({ 'src/styles/tokens.css': css }, { include: [], sizes: false }, (r) => {
    // only the second --chip-pad of :root: the one in .card and the one in @media are other blocks, which may override on purpose
    assert.deepEqual(by(r), ['src/styles/tokens.css:4 duplicate']);
    assert.match(r.problems[0].message, /--chip-pad is defined twice in one block \(first on line 2\)/);
  });
  // in a component too, a <style> block and a plain stylesheet alike; a value with a brace in a string does not confuse the blocks
  withSite(
    {
      'src/styles/tokens.css': ':root { --color-a: #2457f5; }\n',
      'src/components/Dup.astro': '<div class="x"></div>\n<style>\n  .x {\n    --x-gap: var(--color-a);\n    content: "{";\n    --x-gap: var(--color-a);\n  }\n</style>\n',
      'src/styles/page.css': '.y { --y-a: 1; }\n.z { --y-a: 2; }\n',
    },
    { sizes: false },
    (r) => assert.deepEqual(by(r), ['src/components/Dup.astro:6 duplicate']),
  );
});

test('the duplicate check is linear: a large tokens file with many blocks and properties is read at once', () => {
  const big = Array.from({ length: 4000 }, (_, i) => `.b${i} {\n${Array.from({ length: 20 }, (_, j) => `  --p-${j}: ${j}px;`).join('\n')}\n}\n`).join('');
  withSite({ 'src/styles/tokens.css': big }, { include: [], sizes: false }, (r) => assert.deepEqual(r.problems, []));
  const started = Date.now();
  withSite({ 'src/styles/tokens.css': big + ':root {\n  --q: 1;\n  --q: 2;\n}\n' }, { include: [], sizes: false }, (r) => assert.equal(r.problems.length, 1));
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});
