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
attributes of `.astro`, `.vue` and `.svelte` files, and every `.css` and `.scss` file under `src/`, except the tokens
file itself, where the values live.

| Rule | A problem is | Example |
|---|---|---|
| `raw` | a colour or a size typed into a component | `color: #fff`, `padding: 12px`, `border: 1px solid red`, `gap: calc(100% - 2rem)` |
| `unknown` | a `var(--name)` that nothing defines | `box-shadow: 0 0 var(--missing-shadow)` |
| `semantic` | a colour in a component token that is not a semantic colour or a `color-mix()` of one | `--btn-bg: var(--blue-500)`, `--btn-fg: #fff` |

- **Colours** are hex values, colour functions (`rgb()`, `hsl()`, `oklch()`, `color()` and the rest) and, in a colour
  property (`color`, `background`, `border`, `box-shadow`, `fill` and so on), colour names such as `red`. `transparent`,
  `currentColor`, `inherit` and a word in a font name or a string are not colours. A colour in a `var()` fallback
  (`var(--c, #000)`) is typed in too, and counts.
- **Sizes** are lengths: `px`, `rem`, `em`, `vw`, `vh` and the other units. `0` and a one-pixel hairline (`1px`) are
  allowed. Percentages, `auto`, `fr` and unitless numbers are not sizes. A size inside a string or `url()` is not one.
- **A `var()` with a fallback** (`var(--x, 4px)`) may name a property nothing defines. Everything a stylesheet, the
  tokens file, an inline `style`, or a script (`style.setProperty('--x', …)`) defines counts as defined.
- **A semantic colour** is a custom property whose name starts with `--color-`. A component token whose colour comes from
  a primitive (`--blue-500`) is flagged, because the colour picker changes the semantic colour and the component would not
  follow.

## Settings

All optional, under `design.check`:

```js
design: {
  tokens: 'src/styles/tokens.css',
  check: {
    include: ['src'],                 // folders to read, relative to the site
    exclude: ['src/legacy'],          // paths left out
    tokens: ['src/styles/dark.css'],  // more files that are token layers like the tokens file
    semantic: '--color-',             // the start of a semantic colour's name; false leaves that rule off
    sizes: true,                      // false: check colours only
    allow: ['0', '1px'],              // lengths a component may write
  },
}
```

A theme whose colour tokens share no prefix (`--ink`, `--paper`, `--accent`) sets `semantic: false`: the first two rules still
run, and a colour typed into a component token is still a raw colour. A file that is itself a token layer (a dark theme that sets `--color-surface`) goes in `tokens`, so its values are not
flagged. The check reads the files as text, so it needs no build, and it is quick enough for a pre-commit hook.

The company template does this: `design` in its `markstage.config.mjs`, `npm run check:tokens`, and a test that keeps it
passing.
