# Calls to action

Every button that asks a visitor to book a call opens one dialog. This folder holds the dialog, the bar that follows
the visitor down the page, the popup that appears when they are about to leave, and the cards a page can drop in.
The contact form is in `../contact/`, the animations in `../motion/`.

## The words

- The site's words (name, booking calendar, trust lines, call points, services, the default bar, popup and card text)
  are in `src/content/settings/site.json`. It is edited as a file.
- A topic, a page or a post can set its own bar, popup or card text in its `cta` field. A field it leaves out falls
  back to the topic's, then to the site's. `resolveCta(site, page.cta, topic.cta)` in `resolve.ts` does this; give it
  the most specific layer first. A page that sets `exit: false` has no exit popup.
- Words for the interface itself ("Pick a time", "Close") are in `src/i18n/en/cta.json`.

## A button that opens the dialog

Any link or button with `data-cta` opens it. Use `ui/Button.astro` with `dialog` and `cta`:

```astro
<Button href="/contact/" dialog cta="pricing-hero">Book a free call</Button>
```

- `href` stays the contact page, so a visitor without a script still gets somewhere.
- `cta` names the click (`data-cta-source`). The contact form sends the last one with the message.
- `data-cta-service="<service id>"` on the element makes "Send a message instead" preselect that service. Without it
  the page's own service (`cta.sticky.service`) is used.
- A Ctrl, Cmd, Shift or middle click is left alone: the link opens as a link.
- Never link to the booking calendar from a page. Its address appears only inside the dialog.

## The parts

| Part | What it is | Where to put it |
| --- | --- | --- |
| `CtaDialog.astro` | The booking dialog. | Once, in the base layout. |
| `StickyCta.astro` | The bar at the top: one line, the trust lines, a button, a close button, a reading line. It shows once the page's `h1` has scrolled away. | Once, in the base layout. |
| `ExitPopup.astro` | The popup for a pointer leaving through the top, once a day, desktop only. | Once, in the base layout. |
| `ClosingCard.astro` | The card after an article. `<ClosingCard cta={cta} source="closing:my-post" />` | After the article. |
| `OfferBox.astro` | The dark box with two icons joined by moving dots, chips, one main button to a page of the site and a quiet link that opens the dialog. | In a page or an article, where an offer fits. |
| `FaqAsk.astro` | The strip under a FAQ. | After the questions. |
| `TrustList.astro` | The site's trust lines, each with a tick. | Beside a button. |

## When the bar hides

Mark any element `data-cta-band` and the bar stays out of the way while it is on screen. The closing card, the offer
box, the FAQ strip and the contact form are marked already. The bar also hides while a dialog is open, on the contact
page and the thank-you page, and for the rest of the visit once the visitor closes it.

## Browser code

`client.ts` exports `initCta`, called from `src/scripts/site.ts`. It is safe on a page that has none of the parts.
`dialog.ts`, `sticky.ts` and `exit.ts` each do one job. `keys.ts` holds the storage names they share.

## Checking it

`/styleguide/cta/` shows every part once. `test/cta.test.mjs`, `test/cta-contact.test.mjs` and `test/motion.test.mjs`
run against it.
