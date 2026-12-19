---
name: "Groove Sheet"
description: "Minimalist, paper-inspired drum notation and practice interface with crisp monospace telemetry and high-contrast ink."
---

## Overview

Groove Sheet is a focused drum notation and rhythm practice design for reading on mobile. A warm paper surface, deep charcoal ink, and hairline rules keep the score legible. Vermilion distinguishes the live playhead, progress indicator, and active measure number from the written notes.

## Colors

The light palette lives in [app/globals.css](app/globals.css). Paper is `#FAF8F5`, ink is `#1A1917`, muted text is `#66625B`, and outlines are `#D9D4CC`. The playhead and progress use `#C83226`. The darker `#A51610` also marks keyboard focus and errors. Focused ranges have a tinted background and an inset rule, while scored hits and feedback use a separate palette for the five timing grades. Take review uses muted gray for reference instruments.

## Typography

Use **Hubot Sans** for titles and the BPM input, **Commissioner** for body copy and control labels, and **Reddit Mono** for measure numbers, timing offsets, and other tabular readouts. The fonts are bundled locally. The library heading scales from 30 to 44 px and the practice title from 20 to 24 px. Readouts that change during playback use tabular numerals.

## Layout and controls

The library uses a sticky header and a fluid list. Practice uses a viewport-height grid with the header above an independently scrolling score and the transport pinned below it. Content has 16 px side gutters and a maximum width of 1120 px. The notation reflows into rows sized to the viewport. The take review stacks the exercise and performance scores on narrow screens and places them side by side on wider screens.

Use flat paper surfaces, 1 px rules, and modest corner radii. Transport and header controls stay compact on narrow screens. Focusable controls use a visible outline. Show section names at the start of each section and include them alongside the note summaries in accessible measure descriptions.

## Motion and interaction

The playhead follows playback continuously. Score following leaves room for upcoming bars and yields when the user scrolls ahead. In guided practice, tapping a bar seeks to it. Dragging across bars selects a range, and on touch screens a brief hold starts range selection. The same seek and range selection actions are available from the keyboard.

Use 100 ms ease-out transitions for controls and 160 ms ease-out entrances for views and panels. Panels travel at most 4 px. Keep the notation, playhead, progress bar, and hit feedback immediate. Define motion in the shared stylesheet under `prefers-reduced-motion: no-preference`. With reduced motion, controls and panels change instantly and score following jumps directly to the target position.

## Copy and implementation

Keep copy concise in Argentine Spanish and English. Maintain equivalent keys and ICU arguments in the two [translation catalogs](messages/README.md). The React components live in [components/](components/), with [VexFlow engraving](lib/notation/engraving.ts) and [global styles](app/globals.css) shared across the score views.
