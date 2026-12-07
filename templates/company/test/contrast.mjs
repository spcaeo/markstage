// The contrast check behind test/look.test.mjs: the colour of every visible piece of text against
// what is behind it must reach 4.5 to 1, or 3 to 1 for large text (24px and up, or 18.66px and up in bold; the WCAG
// definition of large). Not a test itself (no .test.mjs name).
//
// What is behind a piece of text:
// - a plain background: the page lists the background colours of the text's own box and of every box around it and
//   lays them over one another, from the page outward. The text colour is laid over the result (a colour with
//   some see-through, or a box with an opacity, counts as it looks).
// - a gradient, a picture, a frosted (backdrop-filter) panel, or a stack of see-through boxes with nothing opaque
//   under it: the real pixels. The page is drawn once with all text made see-through, and the box of the text is
//   cut out of that picture. The check takes the WORST pixel in the box (the one nearest the text colour in
//   lightness), so a glow behind one end of a line cannot hide a weak spot. A gradient passes only when its
//   weakest point passes.
import sharp from 'sharp';

/** Linear light of one 0-255 channel. */
const lin = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** The WCAG contrast of two colours ([r, g, b]). */
export function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** A colour `top` ([r, g, b, a]) laid over `under` ([r, g, b], opaque). */
const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));

// Runs in the page: every visible piece of text with its colour, its box and what is known about its background.
const COLLECT = (scope) => {
  const parse = (value) => {
    // computed colours come back as rgb(), rgba() or color(srgb r g b / a)
    const nums = (value.match(/-?\d*\.?\d+(?:e-?\d+)?%?/g) ?? []).map((n) => (n.endsWith('%') ? parseFloat(n) / 100 : parseFloat(n)));
    if (value.startsWith('color(')) return [nums[0] * 255, nums[1] * 255, nums[2] * 255, nums[3] ?? 1];
    return [nums[0], nums[1], nums[2], nums[3] ?? 1];
  };
  document.querySelectorAll('[data-reveal]').forEach((e) => e.classList.add('is-in'));
  const items = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim();
    const el = n.parentElement;
    if (!text || !el || el.closest('svg, script, style, noscript, template, [hidden]')) continue;
    if (scope && !el.closest(scope)) continue;
    if (!/\p{L}|\d/u.test(text)) continue; // only symbols: a bullet, an arrow
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    // the colour the text is really painted with, with the opacity of the boxes around it
    let alpha = 1;
    const layers = [];
    let hasPicture = false;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      alpha *= Number(s.opacity);
      if (s.backgroundImage !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none')) hasPicture = true;
      const bg = parse(s.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
    }
    let base = null;
    for (const bg of layers.reverse()) {
      if (!base) base = bg[3] >= 0.999 ? [bg[0], bg[1], bg[2]] : null;
      else base = [0, 1, 2].map((i) => bg[i] * bg[3] + base[i] * (1 - bg[3]));
    }
    // see-through layers with nothing opaque under them have no known colour: the pixels decide
    const fill = parse(cs.webkitTextFillColor || cs.color);
    items.push({
      text: text.slice(0, 40),
      where: `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''}`,
      x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height,
      color: [fill[0], fill[1], fill[2], fill[3] * alpha],
      base, needsPixels: hasPicture || !base,
      size: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 700,
    });
  }
  return items;
};

/** Extra style that makes every piece of text see-through, so a screenshot shows only what is behind the text. */
const HIDE_TEXT = '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; } ::placeholder { color: transparent !important; }';

/**
 * Checks the visible text of the page `page` is on: returns the problems, as strings (an empty list is a pass).
 * `label` names the page in each. The page should be loaded, at the top, with reduced motion so nothing is mid-move.
 * `scope` (a selector) limits the check to the text inside it.
 */
export async function contrastProblems(page, label, scope) {
  // The page is measured and photographed in a window as tall as the page, so a rule written in screen heights (a band
  // that is at least one screen tall) cannot move anything between the two steps.
  const original = page.viewportSize();
  try {
    for (let i = 0; i < 5; i++) {
      const height = Math.min(16000, await page.evaluate(() => document.documentElement.scrollHeight));
      if (height === page.viewportSize().height) break;
      await page.setViewportSize({ width: original.width, height });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    return await check(page, label, scope);
  } finally {
    await page.setViewportSize(original);
  }
}

async function check(page, label, scope) {
  const items = await page.evaluate(COLLECT, scope);
  if (!items.length) return [`${label}: no visible text was found`];
  let pixels;
  if (items.some((i) => i.needsPixels)) {
    const style = await page.addStyleTag({ content: HIDE_TEXT });
    try {
      const shot = await page.screenshot({ fullPage: false });
      pixels = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    } finally {
      await style.evaluate((el) => el.remove());
    }
  }
  const problems = [];
  for (const it of items) {
    const large = it.size >= 24 || (it.size >= 18.66 && it.bold);
    const need = large ? 3 : 4.5;
    let worst = Infinity;
    if (!it.needsPixels) {
      worst = ratio(over(it.color, it.base), it.base);
    } else {
      const { data, info } = pixels;
      const x0 = Math.max(0, Math.floor(it.x)), y0 = Math.max(0, Math.floor(it.y));
      const x1 = Math.min(info.width, Math.ceil(it.x + it.w)), y1 = Math.min(info.height, Math.ceil(it.y + it.h));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 24)), stepY = Math.max(1, Math.floor((y1 - y0) / 8));
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          const k = (y * info.width + x) * info.channels;
          const bg = [data[k], data[k + 1], data[k + 2]];
          worst = Math.min(worst, ratio(over(it.color, bg), bg));
        }
      }
    }
    if (worst < need) problems.push(`${label}: ${worst.toFixed(2)} to 1, needs ${need}, "${it.text}" (${it.where}, ${it.size}px)`);
  }
  return problems;
}
