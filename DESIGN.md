# PoE Party design

## Overview

The entry pages pair a faint constellation with editorial typography. Inside the workspace, a full-width top bar and grouped sidebar frame the open content canvas. Dense screens keep their focus on data, controls, and the next action.

## Colors

The shared dark palette uses a charcoal canvas `#11100F`, work surfaces `#1A1816`, raised overlays `#24211E`, and ivory reading text `#E3DDD2`. Aged brass `#C4A676` marks primary actions, with lighter tones for links, selected markers, and keyboard focus. Use `border-divider` for structure and `border-control` for interactive boundaries. Wealth charts use verdigris and value accents use muted amber. Feedback, item rarity, modifiers, and sockets keep their distinct colors. The semantic roles live in `src/index.css`.

## Typography

Use Cinzel Medium for the wordmark, major headings, and prominent strategy titles. Use warm ivory `#C4B8A5` for headings on opaque work surfaces and the corresponding foreground token on interactive fills. Set data, labels, and controls in the system sans-serif, with tabular numerals for comparable values. The self-hosted Cinzel face is distributed under the [SIL Open Font License](src/assets/fonts/cinzel-OFL.txt).

## Layout

The landing page pairs a decorative panel with a short product headline, two actions, and a sample result. The scene sits beside the headline and above it on phones. Sign-in shares the scene and uses an opaque panel for the connection action and access details.

At 1024 CSS pixels, an inset top bar anchors the brand and workspace switcher at left and currency, live status, and account controls at right. The 216 px navigation column contains a sidebar that ends below its links and scrolls independently on short screens. The current destination uses a tinted fill, a highlighted icon, and `aria-current`. Public routes group the sample destinations above Explore links. Below 1024 px, the dashboard uses a five-group bottom dock with safe-area spacing. The sample keeps four workspace links and an Explore menu.

The page canvas extends to the content gutters. Shared page headings sit above opaque controls and reading surfaces. Today places the active strategy and latest result with its action in one compact summary. The two sections stack within that surface on phones. Wealth history and metrics sit together where space allows. Economy places stash value, pricing coverage, and snapshot controls together, followed by full-width history and breakdown. Analysis places current progress above recommendations.

## Components

The HTML declares dark on every route. The document root supplies the same semantic tokens to entry pages, workspace and public tools, and portal-based controls across games and leagues.

### Workspace frame

Give the masthead and sidebar related charcoal surfaces, subtle edges, and a deeper lower trailing curve. The inset shapes identify both navigation surfaces while keeping the reading pane open. Narrow layouts use a continuous top bar and a bottom dock with the same tones. Forced-colors mode uses system borders and surfaces.

Use plain semantic borders on tables, cards, filters, and overlays.

### Entry scene

On home and sign-in, a static CSS constellation uses a double ring and branching nodes inspired by passive-tree paths. The linework fades into the edges of its panel, separate from the copy and actions. Forced-colors mode hides the decorative panels and brings the content forward. Item imagery follows the app's existing game-data sources.
