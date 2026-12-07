---
title: The article style guide, with every part in one place
description: A living style guide for articles. Every part a post can use appears once below, written the way a writer writes it.
date: 2026-12-05T09:00:00Z
modified: 2026-12-06T09:00:00Z
updatedNote: Added the video block and the key-number tiles.
author: alex-rivera
topic: guides
tags: [style guide, reference]
disclosure: This post is a demo. Every figure and every source in it is made up to show how a part looks.
cover:
  src: posts/cover-style-guide.svg
  alt: A page of colour swatches, lines of text and two buttons
seo:
  description: "A living style guide for articles: headings, key takeaways, callouts, steps, key numbers, tables, quotes, figures, a video, sources and a FAQ."
---

<aside class="takeaways" aria-label="Key takeaways">

**Key takeaways**

- This one post shows every part an article can use.
- Each part is written as plain Markdown or a small HTML block, and the editor shows it as a box.
- If a part looks wrong here, it looks wrong everywhere.
</aside>

This page is the style guide for articles. It is also a test: the build checks that each part below turns into the right markup, and the editor shows each one as a box you can change. Read it from top to bottom once, then use it as a reference.

## Headings and text

Body text is set at a comfortable reading width. **Bold** draws the eye to a key phrase, *italics* mark a term or a title, and `inline code` marks something a person types. A [link to another article](/guides/how-to-plan-a-rollout/) gets a small boxed plus after it; hover or focus it to see a card that previews the page. A [link to another site](https://www.example.org/) shows the domain and its full address instead.

### A third-level heading

Third-level headings sit inside a section. They get a copy-link button, like second-level ones, and they do not appear in "On this page".

#### A fourth-level heading

Fourth-level headings are for the rare case where a section needs a label inside a subsection.

### Lists

An unordered list uses small squares:

- The first point is short.
- The second point is a little longer, so you can see how a line wraps in a narrow column and where the next line starts.
- The third point has a nested list:
  - one nested item
  - another nested item

An ordered list uses mono numerals:

1. Decide what to move.
2. Move it.
3. Close the old place.

### Code

A block of code keeps its spacing and scrolls sideways when it is too wide for the column:

```text
status: in progress
owner: someone-with-a-name
due: the-next-friday-that-is-not-a-holiday-or-a-day-before-one
```

## Key takeaways

The box at the top of this page is the key takeaways part. It is one title line and a list.

## Quotes

> A quote has a rule on its left. The name goes on a last line that starts with a dash.
>
> — Jordan Ellis, Example Co

## Callout

A callout is a call to action in the middle of the text: an icon, a heading, a line, and a button that opens the booking dialog.

<div class="callout"><p class="callout-heading"><strong>Need a hand with the plan?</strong></p><p>Book a free call and we will read the plan with you.</p><p class="callout-action"><a class="button" href="/contact/" data-cta>Book a free call</a></p></div>

## Numbered steps

<div class="steps">

1. **First, name the process.** Steps draw a line down the page as you scroll, where the browser supports it.
2. **Second, move the live items.** Each step has a bold lead and a sentence or two.
3. **Third, close the old place.** The last step has no line below it.
</div>

## Key numbers

<div class="stats"><p class="stat"><span class="stat__num" data-count="120">120</span> <span class="stat__label">example rows moved</span></p><p class="stat"><span class="stat__num" data-count="4">4</span> <span class="stat__label">example weeks to finish</span></p><p class="stat"><span class="stat__num" data-count="92">92%</span> <span class="stat__label">example share of items tracked</span></p><p class="stat"><span class="stat__num" data-count="1.5" data-decimals="1">1.5</span> <span class="stat__label">example days to first reply</span></p></div>

The tiles count up once when they scroll into view. With reduced motion they simply show their final figures. All four figures are made up.

## Tables

A table scrolls inside its own box when it is wider than the column, and the first column stays in view. Columns of numbers line up on the right.

| Plan | Seats | Boards | Price per month |
| --- | --- | --- | --- |
| Starter | 5 | 3 | 0 |
| Team | 25 | 20 | 49 |
| Growth | 100 | 100 | 199 |
| Scale | 500 | 1,000 | 899 |

The plans, seats and prices above are examples. A table wrapped in a stack block turns into one card per row on a phone:

<div class="table-stack">

| Part | Where it is written | Edited as |
| --- | --- | --- |
| Callout | A single line of HTML | A card with a button |
| Steps | A block with a list | A numbered timeline |
| FAQ | A details block | A question and its answer |
</div>

## Figures

A picture with a caption sits in a hairline frame and keeps the reading width:

<figure>

![Seven bars rising from left to right with a line across them](../../assets/uploads/posts/figure-trend.svg)

<figcaption>A normal figure: the same width as the text.</figcaption>
</figure>

A figure marked as wide uses the whole column:

<figure class="wide">

![Four loose sheets on the left, one shared board on the right](../../assets/uploads/posts/figure-before-after.svg)

<figcaption>A wide figure: as wide as the cover, for pictures with a lot in them.</figcaption>
</figure>

## Video

A video is a poster with a play button. The player is created only when you press play, so the page loads nothing from the video site before that. The chapters jump to a moment.

<div class="video" data-video="xxxxxxxxxxx" data-title="A pilot week, day by day" data-length="4:12" data-date="2026-12-02" data-poster="posts/video-poster-pilot-week.svg">

A demo video. Its address is a placeholder and it plays nothing real.

- 0:00 Introduction
- 1:05 The board on Monday
- 2:30 The board on Wednesday
- 3:40 The decision on Friday
</div>

## Sources

<aside class="sources" aria-label="Sources">

**Sources**

1. [An example source about pilots](https://www.example.org/pilots), Example Press, read 3 Dec 2026. What this source supports.
2. [An example source about tables](https://www.example.org/tables), Example Journal, read 3 Dec 2026. What this source supports.
3. [An example source about reading time](https://www.example.org/reading-time), Example Institute, read 3 Dec 2026. What this source supports.
</aside>

## Questions and answers

<details>
<summary><h3>What does the FAQ part do?</h3></summary>

It draws a run of questions as one block with a count, an "Expand all" button and one answer open at a time if you like.

</details>

<details>
<summary><h3>Is the FAQ also written for search engines?</h3></summary>

Yes. The page's structured data lists exactly these questions and answers, so what a search engine reads is what you read.

</details>

<details>
<summary><h3>Where does the FAQ go?</h3></summary>

Anywhere in the body. Most posts put it near the end, before the sources.

</details>
