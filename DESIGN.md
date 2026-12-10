# PoE Party design

## Overview

The entry pages pair a luminous gold wash with confident sans-serif type. Inside the workspace, a full-width masthead and continuous navigation rail frame the content. Use gold to make the current selection and primary action easy to find.

## Colors

The shared dark palette uses a near-black canvas `#080809`, graphite surfaces `#141416`, raised overlays `#1D1E21`, and pale reading text `#E4E2DD`. Gold `#D7AD60` marks primary actions, with lighter tones for links, selected labels, and keyboard focus. Use `border-divider` for structure and `border-control` for interactive boundaries. Wealth charts use verdigris and value accents use muted amber. Feedback, item rarity, modifiers, and sockets keep their distinct colors. The semantic roles live in `src/index.css`.

## Typography

Use the system sans-serif for headings, body copy, data, and controls. Give the home headline bolder weight, wider tracking, and a gold second line. Use compact sentence-case headings in the workspace and tabular numerals for comparable values. Reserve Cinzel Medium for the wordmark and prominent strategy titles. The self-hosted face is distributed under the [SIL Open Font License](src/assets/fonts/cinzel-OFL.txt).

## Layout

The landing page pairs a decorative wash with a short product headline, two actions, and a sample result. The scene sits beside the headline and above it on phones. Sign-in shares the scene and uses an opaque panel for the connection action and access details.

At 1024 CSS pixels, the full-width masthead anchors the brand and workspace switcher at left and currency, live status, and account controls at right. The continuous 216 px navigation rail scrolls independently on short screens. The current destination uses a gold marker, a tinted fill, and `aria-current`. Public routes group sample destinations above Explore links. Below 1024 px, the dashboard uses a five-group bottom dock with safe-area spacing. The sample keeps four workspace links and an Explore menu.

The page canvas extends to the content gutters. Shared page headings sit above opaque controls and reading surfaces. Today leads with the active strategy and latest result with its action in one summary, followed by compact metrics and available wealth history. Economy puts stash value, pricing coverage, and snapshot controls together, followed by history and breakdown. Members and Party Runs use list-detail layouts where the content area can support them. Analysis puts active work before finished runs and progress above recommendations.

## Components

The HTML declares dark on every route. The document root supplies the same semantic tokens to entry pages, workspace and public tools, and portal-based controls across games and leagues.

### Workspace frame

Give the masthead, sidebar, and mobile dock flat graphite surfaces with single divider lines. Use small corner radii on controls and panels. Forced-colors mode uses system borders and surfaces.

Use plain semantic borders on tables, cards, filters, and overlays.

### Entry scene

On home, layered CSS gradients use a fine rim of gold and a shaded fold to suggest depth against a near-black canvas. Use a quieter version on sign-in and a shallower treatment above the copy on phones. Keep the artwork separate from text and actions. The landing page uses hairline bronze dividers, small corner radii, and subtly shaded frames for the sample result and closing call to action. Forced-colors mode hides the artwork and brings the content forward. Item imagery follows the app's existing game-data sources.
