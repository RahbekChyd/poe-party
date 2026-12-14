# PoE1 / PoE2 Capability Matrix

This document tracks workspace capabilities by game. Signed-in players can create workspaces for either game. PoE2 uses the official `poe2` realm for leagues and characters.

| Area | Status | Notes |
| --- | --- | --- |
| Group model and active workspace context | `both` | Groups now carry `game` plus `league`, and the active workspace derives `game`, `league`, `apiRealm`, and capabilities. |
| Party onboarding | `both` | **Create a party** chooses game and league and starts with one member. **Redeem invitation** joins an existing workspace. |
| Group switcher and workspace labels | `both` | Group selection surfaces now show both game and league so overlapping league names do not confuse users. |
| Party runs | `both` | With Party Runs enabled, both games support private timers, manual recaps, and workspace history. PoE1 also supports log imports, teammate log comparison, and snapshot-backed valuation. |
| Find a party | `both` | Verified admins can recruit in eligible public leagues in either game. PoE1 additionally supports verified private league listings. Players redeem a workspace invitation to join after a trial. |
| OAuth-based account access | `both` | OAuth character sync and profile sync are shared across both games. |
| League selection | `both` | PoE1 can enrich the picker with account leagues. The public picker can use the same-origin poe.ninja economy catalog when the league function is unavailable. Party creation offers Standard and Hardcore when both lookups fail. Authenticated PoE2 private league discovery requires a live OAuth confirmation before enabling it in the picker. |
| Character sync | `both` | Character sync uses game-aware realms and class normalization for both games. |
| Character portraits | `both` | Members and Directory use game-specific class and ascendancy art. PoE2 loads illustrations from GGG’s passive-tree export. |
| Character profiles and public profile views | `both` | Both games show equipment, jewels and passive allocations. [PoE1 item details](poe1-item-presentation.md) include linked sockets, equipped flasks and Abyss jewels. [PoE2 item details](poe2-item-presentation.md) separate equipment sockets, rune and Bonded effects, and skill supports. PoE2 also shows weapon-set passives. |
| Atlas tree handling | `poe1-only` | Atlas tree URLs, atlas profile rendering, and atlas planning remain PoE1-only. |
| Stash snapshots | `poe1-only` | PoE2 snapshot creation, scheduling, and stash sync depend on official account stash list and content endpoints. |
| Group economy and wealth history | `poe1-only` | Group stash valuation, wealth history, tab pricing, and stash-based totals stay unchanged for PoE1. |
| Market overview | `both` | PoE1 Economy displays amounts in Chaos or Divines. PoE2 Economy searches exchange items in the workspace league, displays estimates in Exalted or Divines, and explains that party wealth tracking and snapshots depend on PoE2 stash access. |
| poe.ninja integrations | `both` | PoE2 quotes use the exchange response’s reference currency and rates. A missing league in the provider catalog means prices have yet to publish for that league. |
| Strategy basics | `both` | Strategy name, description, difficulty, visibility, subscriptions, active-strategy selection, and shared notes work in both games. |
| Atlas, Thread, and map strategy planning | `poe1-only` | Atlas tree URLs, Thread planning (with saved Scarabs retained as legacy references), and map-cost-specific planning stay hidden for PoE2 workspaces. |
| Public strategy discovery and subscriptions | `both` | Public listings, previews, and subscriptions are scoped by both `game` and `league`. |
| Public character and group directory | `both` | Search and detail flows are scoped by both `game` and `league`, preventing PoE1 and PoE2 bleed-through. |
| Gear suggestions | `both` | Both games support manual gear suggestions and unique item autocomplete. PoE2 uses its own league item catalogue and supports free-text names while data is unavailable. |
| Optimizer and trade-analysis tooling | `poe1-only` | The current optimizer stack is gated off for PoE2 pending a separate spike around PoB, trade stats, and party semantics. |
| Query and cache boundaries | `both` | Game-sensitive data uses `game + league` keys to avoid stale or mixed results after workspace switches. |
| Future PoE2 expansion | `planned` | Account stash and wealth tracking, Atlas planning, and a PoE2 optimizer each require upstream validation. |

GGG documents the PoE2 Character API, public leagues, and historical Currency Exchange data. The Account Leagues endpoint lists the `poe2` realm even though its navigation label still says PoE1 only. GGG lists Account Stashes as PoE1 only. [GGG API reference](https://www.pathofexile.com/developer/docs/reference)

GGG's public league catalog requires an OAuth client with the `client_credentials` grant and `service:leagues` scope. The poe.ninja fallback lists public PoE2 economy leagues and may omit leagues outside its coverage. New parties can select PoE2 leagues outside the legacy Early Access realms. [GGG OAuth scopes](https://www.pathofexile.com/developer/docs/authorization#scopes) · [poe.ninja economy leagues](https://poe.ninja/docs/api#economy-leagues)

PoE2 Economy uses poe.ninja’s published exchange categories. `primaryValue` is quoted in `core.primary`, and `core.rates` supplies conversion multipliers. Item images use the provider’s artwork paths, with placeholders for missing images. [poe.ninja API reference](https://poe.ninja/docs/api)

## Guardrails

- Preserve existing PoE1 behavior unless a change is specifically required to support both games.
- Treat PoE2 as first-class for shared workflows, not as a reskinned PoE1 workspace.
- Prefer capability checks over scattered `poe1` conditionals in UI and sync code.
- Keep public discovery, subscriptions, and caches scoped by both game and league.
- Members can recover item details by ID from the selected snapshot. Directory relies on the saved display fields alone. Keep new nested fields in the character sync allowlist because the public projection strips item IDs and notes without filtering arbitrary nested metadata. Older public snapshots may lack socket positions and modifier flags.
