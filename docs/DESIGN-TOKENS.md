# Design tokens: the check that keeps the pickers honest

A site with `design.tokens` in `markstage.config` lets its owner change a colour, a font or a size in the editor's
Design screen, and every part of the site follows. That only works while the components read their colours and sizes
from the tokens file. A colour typed straight into a component's CSS is silently missed by the pickers: the owner changes
the brand colour and one button stays the old one.

`markstage check tokens` finds those places.

```
markstage check tokens [--root <site>] [--json]
```

Run it in the site (or give `--root`). It exits 0 when the components follow the tokens, and 1 with one line per
problem, `file:line  rule  what is wrong`, when they do not. `--json` prints the same as data, for a build or a CI step.

```js
// markstage.config.mjs
design: { tokens: 'src/styles/tokens.css' }
```

## What it checks

The check reads three layers, the way a site with a well-kept token file is built: the **primitives** (`--blue-500:
#2457f5`), the **semantic colours** that point at them (`--color-primary: var(--blue-500)`) and the **component tokens**
a component declares from those (`--btn-bg: var(--color-primary)`). It reads the `<style>` blocks and `style=""`
attributes of `.astro`, `.vue` and `.svelte` files, and every `.css` and `.scss` file under `src/`. The tokens file
itself is where the values live, so a base token in it may be raw; only its component tokens are judged (see below).

| Rule | A problem is | Example |
|---|---|---|
| `raw` | a colour or a size typed into a component | `color: #fff`, `padding: 12px`, `border: 1px solid red`, `gap: calc(100% - 2rem)` |
| `unknown` | a `var(--name)` that nothing defines | `box-shadow: 0 0 var(--missing-shadow)` |
| `semantic` | a colour in a component token that is not a semantic colour or a `color-mix()` of one | `--btn-bg: var(--blue-500)`, `--btn-fg: #fff` |
| `duplicate` | a custom property declared twice in one block, in a component or the tokens file: the later value silently wins, so the first is dead and whatever was tuned against it moves | `:root { --chip-pad: .5rem; … --chip-pad: 2rem; }` |

- **Colours** are hex values, colour functions (`rgb()`, `hsl()`, `oklch()`, `color()` and the rest) and, in a colour
  property (`color`, `background`, `border`, `box-shadow`, `fill` and so on), colour names such as `red`. `transparent`,
  `currentColor`, `inherit` and a word in a font name or a string are not colours. A colour in a `var()` fallback
  (`var(--c, #000)`) is typed in too, and counts.
- **Sizes** are lengths: `px`, `rem`, `em`, `vw`, `vh` and the other units. `0` and a one-pixel hairline (`1px`) are
  allowed. Percentages, `auto`, `fr` and unitless numbers are not sizes. A size inside a string or `url()` is not one.
  Which properties are checked is a setting: see "Which sizes are checked".
- **Twice in one block** means the same braces: a custom property set again in another rule, in `@media` or in a nested
  rule is an override on purpose and is not flagged.
- **A `var()` with a fallback** (`var(--x, 4px)`) may name a property nothing defines. Everything a stylesheet, the
  tokens file, an inline `style`, or a script (`style.setProperty('--x', …)`) defines counts as defined.
- **A semantic colour** is a custom property whose name starts with `--color-`. A component token whose colour comes from
  a primitive (`--blue-500`) is flagged, because the colour picker changes the semantic colour and the component would not
  follow. The check **follows `var()` chains** and judges where the chain ends: `--tech-bg: var(--tone-grey)` is fine
  when `--tone-grey` is `var(--color-surface-grey)`. A chain that ends at a raw colour is named with its steps
  (`--tone-mid → --tone-raw`). A chain may be 8 steps long; a longer one, or one that loops back on itself, is reported.
  A `color-mix()` is judged for each token it mixes.
- **A chain is a colour only while each step is one colour**: a literal, a colour function, `color-mix()`,
  `light-dark()`, a colour name or a `var()`. A shadow (`--shadow-menu: 0 4px 12px rgb(0 0 0 / 0.1)`), a gradient or a
  border shorthand holds a colour among other parts, so it is not a colour and the chain stops there:
  `--menu-shadow: var(--shadow-menu)` is fine. A token used where a colour goes is still judged, inside a shadow too:
  `--menu-ring: 0 0 0 1px var(--black-50)` is flagged when `--black-50` is a primitive colour.

## Settings

All optional, under `design.check`:

```js
design: {
  tokens: 'src/styles/tokens.css',
  check: {
    include: ['src'],                 // folders to read, relative to the site
    exclude: ['src/legacy'],          // paths left out
    tokens: ['src/styles/dark.css'],  // more files that are token layers like the tokens file
    componentTokens: ['--card-', '--btn-'], // the component tokens in the tokens files, by the start of their names
    semantic: '--color-',             // the start of a semantic colour's name; false leaves that rule off
    sizes: { check: ['font-size', 'margin*'], ignore: ['margin-left'] }, // which sizes (see below); true: all, false: none
    allow: ['0', '1px'],              // lengths a component may write
  },
}
```

A theme whose colour tokens share no prefix (`--ink`, `--paper`, `--accent`) sets `semantic: false`: the first two rules still
run, and a colour typed into a component token is still a raw colour. A file that is itself a token layer (a dark theme that sets `--color-surface`) goes in `tokens`, so its values are not
flagged. The check reads the files as text, so it needs no build, and it is quick enough for a pre-commit hook.

### Component tokens in the tokens file

A tokens file usually holds two kinds of custom property. **Base tokens** are the values: primitives (`--blue-500:
#2457f5`) and the semantic colours (`--color-primary`). They may be raw, that is what the file is for. **Component
tokens** are what one component reads (`--card-edge`, `--btn-bg`). They must point at a semantic colour, like a
component's own tokens do, so that a change of the brand colour reaches them. A raw colour there is the same bug as in a
component, only easier to miss. The check finds them in one of two ways:

```css
:root {
  --blue-500: #2457f5;                 /* base: may be raw */
  --color-primary: var(--blue-500);
  --card-edge: #abcdef;                /* named by componentTokens: ['--card-'], so this is flagged */
  /* markstage:component-tokens */
  --tile-glow: rgb(10 20 30 / 0.4);    /* in a marked section: flagged too */
  /* markstage:base-tokens */
  --space-4: 1rem;                     /* base again */
}
```

`componentTokens` is a list of name prefixes. A comment `markstage:component-tokens` starts a section of component
tokens in the file and `markstage:base-tokens` ends it (with no end comment, the section runs to the end of the file; a
later `markstage:component-tokens` starts another section).
With neither, the tokens file is not judged.

A theme often puts base tokens in later blocks too: the dark colours in `[data-theme="dark"]` or a
`prefers-color-scheme` query, after the component tokens. Mark such a block with `markstage:base-block` and only that
block is base; the section goes on after it:

```css
/* markstage:component-tokens */
.card { --card-edge: var(--color-line); }
/* markstage:base-block */
[data-theme="dark"] { --color-line: #2a2a2a; }        /* base: may be raw */
@media (prefers-color-scheme: dark) {
  /* markstage:base-block */
  :root { --color-line: #2a2a2a; }                    /* base */
  .tile { --tile-glow: var(--color-line); }           /* still a component token */
}
```

The comment marks the next block that opens after it; written inside a block with no block after it, it marks the block
it sits in. A block marked this way contains no component tokens even inside a section (a name in `componentTokens` is
still judged wherever it is). Files without the comment are checked as before.

A theme with a single `:root` has no block to mark. End a base line with the comment `markstage:base` instead, and the
declarations on that line are base tokens, inside a section and under a `componentTokens` prefix alike:

```css
:root {
  /* markstage:component-tokens */
  --card-edge: var(--color-line);
  --card-ink: #111111; /* markstage:base */   /* base: may be raw */
  --tile-glow: var(--color-line);
}
```

The comment must be on the same line as the declaration (its first line, for a value that runs over several). A component token gets the same rules as a component: a raw colour, a
primitive, or a chain that does not end at a semantic colour is flagged, and so is a raw length in a property the size
setting checks.

### Which sizes are checked

A length typed into a component is not always a mistake. A `width: 320px` or a `top: 12px` is layout, and a
`transform: translate(10px)` is motion. A font size, a margin, a radius or a shadow is a design value that belongs in a
token. `sizes` says which is which, by property name (`*` stands for any characters):

```js
sizes: {
  check: ['font-size', 'line-height', 'margin*', 'padding*', 'gap', 'border-radius', 'box-shadow'],
  ignore: ['width', 'max-width', 'min-width', 'height', 'top', 'left', 'right', 'bottom', 'inset*', 'transform', 'translate'],
}
```

A property is checked when it matches `check` and does not match `ignore`. A list you leave out keeps its default, so
`sizes: { ignore: ['margin-left'] }` adds one exception to the defaults. A custom property is matched by its full name
(`--card-pad`; `ignore: ['--*-width']` leaves out every width token a component declares).

The defaults check typography (`font`, `font-size`, `line-height`, `letter-spacing`, `word-spacing`, `text-indent`),
spacing (`margin*`, `padding*`, `gap`, `row-gap`, `column-gap`, `grid-gap`), borders and radius (`border*`), shadows
(`box-shadow`, `text-shadow`) and every custom property (`--*`). They ignore layout: `width`, `min-width`, `max-width`,
`height`, `min-height`, `max-height`, `top`, `left`, `right`, `bottom`, `inset*`, `transform`, `translate`, `flex-basis`,
`grid-template*`, `aspect-ratio`, `background-position`, `object-position` and `clip-path`.

`sizes: true` checks every property (what 0.6.0 did), and `sizes: false` checks none.

The company template does this: `design` in its `markstage.config.mjs`, `npm run check:tokens`, and a test that keeps it
passing. It sets `sizes: false` because its components keep their own sizes.
