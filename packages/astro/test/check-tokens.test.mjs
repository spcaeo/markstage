// `markstage check tokens` (src/check-tokens.mjs): the three rules on a throwaway site with a three-layer token file
// (primitives, semantic colours, component tokens): no raw colour or size in a component, every var() defined, every
// colour in a component token a semantic colour or a color-mix() of one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { checkTokens, rawColours, rawSizes, regionsOf } from '../src/check-tokens.mjs';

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
  const r = check({ include: ['src/components'], exclude: ['src/components/Good.astro', 'src/components/Script.astro'] });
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
  assert.deepEqual(by(css), ['src/styles/page.css:4 raw']);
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
