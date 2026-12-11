# PoE1 / PoE2 Capability Matrix

This document tracks workspace capabilities by game. PoE2 uses the official `poe2` realm for leagues and characters. Staged environments can open PoE2 workspace creation by configuring the frontend and database allowlists together.

| Area | Status | Notes |
| --- | --- | --- |
| Group model and active workspace context | `both` | Groups now carry `game` plus `league`, and the active workspace derives `game`, `league`, `apiRealm`, and capabilities. |
| Party onboarding | `both` | **Create a party** chooses game and league and starts with one member. **Redeem invitation** joins an existing workspace. |
| Group switcher and workspace labels | `both` | Group selection surfaces now show both game and league so overlapping league names do not confuse users. |
| Party runs | `both` | With Party Runs enabled, both games support private timers, manual recaps, and workspace history. PoE1 also supports log imports, teammate log comparison, and snapshot-backed valuation. |
| Find a party | `both` | Verified admins can recruit in eligible public leagues in either game. PoE1 additionally supports verified private league listings. Players redeem a workspace invitation to join after a trial. |
| OAuth-based account access | `both` | OAuth character sync and profile sync are shared across both games. |
| League selection | `both` | PoE1 can enrich the picker with account leagues. PoE2 uses GGG's public league catalog. Authenticated PoE2 private league discovery requires a live OAuth confirmation before enabling it in the picker. |
| Character sync | `both` | Character sync uses game-aware realms and class normalization for both games. |
| Character profiles and public profile views | `both` | Both games show equipped items and passive allocations. PoE2 also shows its dedicated skill gems, linked supports, and weapon-set passives when present on the synced profile. |
| Atlas tree handling | `poe1-only` | Atlas tree URLs, atlas profile rendering, and atlas planning remain PoE1-only. |
| Stash snapshots | `poe1-only` | PoE2 snapshot creation, scheduling, and stash sync depend on official account stash list and content endpoints. |
| Group economy and wealth history | `poe1-only` | Group stash valuation, wealth history, tab pricing, and stash-based totals stay unchanged for PoE1. |
| Market overview | `both` | PoE1 keeps existing economy flows and PoE2 gets a market-only overview backed by game-aware market adapters. |
| poe.ninja integrations | `both` | Market endpoints are game-aware; PoE1-only item and Thread flows are disabled for PoE2 where the data shape does not map cleanly. |
| Strategy basics | `both` | Strategy name, description, difficulty, visibility, subscriptions, active-strategy selection, and shared notes work in both games. |
| Atlas, Thread, and map strategy planning | `poe1-only` | Atlas tree URLs, Thread planning (with saved Scarabs retained as legacy references), and map-cost-specific planning stay hidden for PoE2 workspaces. |
| Public strategy discovery and subscriptions | `both` | Public listings, previews, and subscriptions are scoped by both `game` and `league`. |
| Public character and group directory | `both` | Search and detail flows are scoped by both `game` and `league`, preventing PoE1 and PoE2 bleed-through. |
| Gear suggestions | `both` | Shared collaboration around manual gear suggestions remains available in both games. |
| Optimizer and trade-analysis tooling | `poe1-only` | The current optimizer stack is gated off for PoE2 pending a separate spike around PoB, trade stats, and party semantics. |
| Query and cache boundaries | `both` | Game-sensitive data uses `game + league` keys to avoid stale or mixed results after workspace switches. |
| Future PoE2 expansion | `planned` | Account stash and wealth tracking, Atlas planning, and a PoE2 optimizer each require upstream validation. |

GGG documents the PoE2 Character API, public leagues, and historical Currency Exchange data. The Account Leagues endpoint lists the `poe2` realm even though its navigation label still says PoE1 only. GGG lists Account Stashes as PoE1 only. [GGG API reference](https://www.pathofexile.com/developer/docs/reference)

## Guardrails

- Preserve existing PoE1 behavior unless a change is specifically required to support both games.
- Treat PoE2 as first-class for shared workflows, not as a reskinned PoE1 workspace.
- Prefer capability checks over scattered `poe1` conditionals in UI and sync code.
- Keep public discovery, subscriptions, and caches scoped by both game and league.
