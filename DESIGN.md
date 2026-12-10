# PoE Party design

## Overview

The entry pages pair a soft wash of color with editorial typography. Inside the workspace, a full-width top bar and grouped sidebar frame the open content canvas. Dense screens keep their focus on data, controls, and the next action.

## Colors

The shared dark palette uses a near-black canvas `#0A0A0B`, graphite work surfaces `#141517`, raised overlays `#1E2023`, and pale reading text `#E3E3E1`. Muted brass `#B69B6B` marks primary actions, with lighter tones for links, selected markers, and keyboard focus. Use `border-divider` for structure and `border-control` for interactive boundaries. Wealth charts use verdigris and value accents use muted amber. Feedback, item rarity, modifiers, and sockets keep their distinct colors. The semantic roles live in `src/index.css`.

## Typography

Use Cinzel Medium for the wordmark, major headings, and prominent strategy titles. Use pale stone `#C4C0B7` for headings on opaque work surfaces and the corresponding foreground token on interactive fills. Set data, labels, and controls in the system sans-serif, with tabular numerals for comparable values. The self-hosted Cinzel face is distributed under the [SIL Open Font License](src/assets/fonts/cinzel-OFL.txt).

## Layout

The landing page pairs a decorative wash with a short product headline, two actions, and a sample result. The scene sits beside the headline and above it on phones. Sign-in shares the scene and uses an opaque panel for the connection action and access details.

At 1024 CSS pixels, an inset top bar anchors the brand and workspace switcher at left and currency, live status, and account controls at right. The 216 px navigation column contains a sidebar that ends below its links and scrolls independently on short screens. The current destination uses a tinted fill, a highlighted icon, and `aria-current`. Public routes group the sample destinations above Explore links. Below 1024 px, the dashboard uses a five-group bottom dock with safe-area spacing. The sample keeps four workspace links and an Explore menu.

The page canvas extends to the content gutters. Shared page headings sit above opaque controls and reading surfaces. Today places the active strategy and latest result with its action in one compact summary. The two sections stack within that surface on phones. Wealth history and metrics sit together where space allows. Economy places stash value, pricing coverage, and snapshot controls together, followed by full-width history and breakdown. Analysis places current progress above recommendations.

## Components

The HTML declares dark on every route. The document root supplies the same semantic tokens to entry pages, workspace and public tools, and portal-based controls across games and leagues.

### Workspace frame

Give the masthead, sidebar, and mobile dock flat graphite surfaces with single divider lines and small corner radii on the inset desktop panels. Forced-colors mode uses system borders and surfaces.

Use plain semantic borders on tables, cards, filters, and overlays.

### Entry scene

On home and sign-in, a static wash blends muted bronze and blue-grey into the canvas through overlapping CSS gradients. The wash sits in open space beside the copy and actions and leaves the shape open to interpretation. Forced-colors mode hides the decoration and brings the content forward. Item imagery follows the app's existing game-data sources.
