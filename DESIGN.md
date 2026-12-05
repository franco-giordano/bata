---
name: "Groove Sheet"
description: "Minimalist, paper-inspired drum notation and practice interface with crisp monospace telemetry and high-contrast ink."
---

## Overview

Groove Sheet is a focused, distraction-free drum notation and rhythm practice design system. Designed for drummers and percussionists reading sheet music on mobile devices, it prioritizes maximum legibility, generous vertical breathing room, and an unmistakable distinction between static musical ink and live playback indicators.

The visual language draws from **Minimalism** and editorial print: a warm, uncoated paper canvas paired with deep charcoal ink, hairline staff rules, and a single vermilion accent reserved strictly for active playback position, progress, and sticking cues.

## Colors

The palette pairs a warm ivory paper ground with deep charcoal ink for musical notation and primary text, reserving vermilion red (`primary` / `playhead`) exclusively for live playback state, progress, and sticking annotations.

- **Primary:** Vermilion red (`#C83226` / `#A51610`), used for the active playhead, progress bar, active measure indicator, and sticking/pedal accents.
- **Surface & Ink:** Warm off-white paper (`#FAF8F5`) with deep charcoal ink (`#1A1917`) and muted warm gray (`#6E6A63`) for metadata.

```yaml
colors:
  playhead: "#C83226"
  ink: "#1A1917"
  staff-line: "#4A4844"
  light:
    primary: "#A51610"
    on-primary: "#FFFFFF"
    primary-container: "#C83226"
    on-primary-container: "#FFE8E4"
    secondary: "#5A5650"
    on-secondary: "#FFFFFF"
    secondary-container: "#EBE7E0"
    on-secondary-container: "#1A1917"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    surface: "#FAF8F5"
    surface-dim: "#F2EFE9"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F7F4EE"
    surface-container: "#F2EFE9"
    surface-container-high: "#EAE6DF"
    surface-container-highest: "#E2DDD5"
    on-surface: "#1A1917"
    on-surface-variant: "#66625B"
    outline: "#8A857D"
    outline-variant: "#D9D4CC"
  dark:
    primary: "#FFB4A9"
    on-primary: "#690002"
    primary-container: "#C83226"
    on-primary-container: "#FFE8E4"
    secondary: "#C8C2B8"
    on-secondary: "#2E2C28"
    secondary-container: "#3D3A34"
    on-secondary-container: "#EAE6DF"
    error: "#FFB4AB"
    on-error: "#690005"
    surface: "#181715"
    surface-dim: "#121110"
    surface-bright: "#2A2825"
    surface-container-lowest: "#121110"
    surface-container-low: "#1F1E1B"
    surface-container: "#252320"
    surface-container-high: "#302D2A"
    surface-container-highest: "#3B3834"
    on-surface: "#F2EFE9"
    on-surface-variant: "#B5AFA6"
    outline: "#8A857D"
    outline-variant: "#3D3A34"
```

## Typography

Groove Sheet uses **Hubot Sans** for titles and tempo readouts, **Commissioner** for clean metadata and transport labels, and **Reddit Mono** for measure counters, beat subdivisions, and tabular telemetry.

```yaml
typography:
  headline-lg:
    fontFamily: "Hubot Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Hubot Sans"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.3px
  title-lg:
    fontFamily: "Hubot Sans"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: -0.2px
  body-md:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Commissioner"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Commissioner"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.4px
  mono-md:
    fontFamily: "Reddit Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Reddit Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0px
```

## Layout & Spacing

The interface uses a **Fluid Grid** optimized for mobile portrait reading (`390px`), with a fixed top header, a full-bleed scrollable notation canvas occupying the entire viewport height between bars, and a pinned bottom transport bar. A strict `4px` / `8px` spacing rhythm keeps measures evenly spaced without visual clutter.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  page-margin: 16px
```

## Elevation & Depth

Groove Sheet is completely flat, relying on **Low-contrast outlines** (`1px` solid `outline-variant` hairlines) and tonal paper contrast rather than drop shadows or blurs. The top header and bottom transport bar are separated from the notation sheet solely by crisp `1px` rules and the red progress indicator.

## Shapes

The design system uses sharp, editorial geometry with minimal rounding, keeping notation containers, progress bars, and action triggers clean and unembellished.

```yaml
rounded:
  none: 0px
  sm: 2px
  DEFAULT: 4px
  md: 8px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and immediate, matching the precision of a metronome. Transport toggles and button presses respond in `100ms`, while the playhead glides smoothly across beats.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  playhead-step:
    duration: 150ms
    delay: 0ms
    timingFunction: linear
```

## Voice & Content Strategy

Copy is concise, utilitarian, and written in Spanish to match the practice context (`compás 12 de 32`, `Loop activo`, `Editar`). Numbers use tabular alignment (`tabular-nums`) so BPM and measure counters never jitter during playback.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
