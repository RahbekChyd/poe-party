# PoE Party design

## Overview

The entry pages pair a luminous gold crescent with confident sans-serif type. Across the app, use near-black surfaces, fine borders, and gold to make the current selection and primary action easy to find.

## Colors

The shared dark palette uses a near-black canvas `#050505`, graphite surfaces `#101012`, raised overlays `#19191B`, and pale reading text `#E4E2DD`. Primary actions use a gold gradient with a narrow highlight along the top. Use `border-divider` for neutral structure and `border-control` for interactive boundaries. On a page's lead surface, keep the fill opaque and give the 1 px rim a bronze highlight that fades into graphite. Wealth charts use verdigris and value accents use muted amber. Feedback, item rarity, modifiers, and sockets keep their distinct colors. The semantic roles live in `src/index.css`.

## Typography

Use the system sans-serif for headings, body copy, data, and controls. Give the home headline bolder weight, wider tracking, and a gold second line. Use compact sentence-case headings in the workspace and tabular numerals for comparable values. Reserve Cinzel Medium for the wordmark and prominent strategy titles. The self-hosted face is distributed under the [SIL Open Font License](src/assets/fonts/cinzel-OFL.txt).

## Layout

The landing page pairs a decorative wash with a short product headline, two actions, and a sample result. The scene sits beside the headline and above it on phones. Sign-in shares the scene and uses an opaque panel for the connection action and access details.

At 1024 CSS pixels, the 216 px sidebar fills the viewport height. It puts the wordmark above the destinations and anchors the party switcher below them. Use spacing to separate the wordmark, navigation groups, and switcher. The destination list scrolls independently on short screens. The footer sits at the end of the reading column. The current destination uses a tinted fill, a full gradient rim, and `aria-current`. The top-right utility cluster stays visible as content scrolls. It includes a direct Chaos Orb and Divine Orb switch with game artwork and a text fallback. Snapshot status remains in the account menu.

Below 1024 px, the workspace switcher and utilities sit above a five-group dock with safe-area spacing. The sample keeps its game and league context, four workspace links, and Explore menu. Public tools use a compact bottom row for Home, Explore, and Sign in.

The page canvas extends to the content gutters. Shared page headings sit above opaque controls and reading surfaces. Today leads with the active strategy and latest result with its action in one summary, followed by compact metrics and available wealth history. Economy puts stash value, pricing coverage, and snapshot controls together, followed by history and breakdown. Members and Party Runs use list-detail layouts where the content area can support them. Analysis puts active work before finished runs and progress above recommendations.

## Components

The HTML declares dark on every route. The document root supplies the same semantic tokens to entry pages, workspace and public tools, and portal-based controls across games and leagues.

### Workspace frame

Give the sidebar, utility cluster, and mobile dock graphite surfaces with fine edges. Use 5 px button corners and 8 px panel corners. HeroUI menus from the sidebar switcher and mobile controls open upward. Forced-colors mode uses system borders and surfaces.

Use plain semantic borders on tables, cards, filters, and overlays.

### Entry scene

On home, layered CSS gradients use a fine rim of gold and a shaded fold to suggest depth against a near-black canvas. Use a quieter version on sign-in and a shallower treatment above the copy on phones. Keep the artwork separate from text and actions. The landing page uses hairline bronze dividers, small corner radii, and subtly shaded frames for the sample result and closing call to action. Forced-colors mode hides the artwork and brings the content forward. Item imagery follows the app's existing game-data sources.
