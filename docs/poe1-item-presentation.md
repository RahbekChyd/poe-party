# PoE1 character item details

The character sync function uses `supabase/functions/_shared/poe1-character-profile.ts` to normalize PoE1 items. Members and Directory use `src/lib/item-presentation.ts` for current and historical snapshots. Keep the visual rules for [PoE2](poe2-item-presentation.md) separate.

## What to preserve

- [GGG's Item schema](https://www.pathofexile.com/developer/docs/reference#type-Item) supplies both item states and individual modifier flags. Preserve each implicit and explicit line in order with its flags. Split multiline descriptions before assigning flags. A state on the whole item cannot identify the affected affix.
- Older exports can use separate crafted, fractured and mutated arrays. Remove copies of flagged explicit lines once during sync. The optimizer combines the explicit and legacy lists. Removing copies again at display time can hide valid repeated rolls. [Foulborn Kikazaru](https://poedb.tw/us/Kikazaru) is an example of a changed modifier.
- Keep [Eldritch implicits](https://www.poewiki.net/wiki/Eldritch_implicit_modifier) and influence labels, anointments, catalyst quality, flask utility effects, Scourge and allocated Crucible modifiers. Show the supplied [cluster jewel enchantments](https://poedb.tw/us/Cluster_Jewel), radius, limits and [timeless jewel seed text](https://www.poewiki.net/wiki/Timeless_Jewel). The popup does not calculate changes to the passive tree.
- Use each nested item's zero-based socket position and the host's socket groups. A gem's attribute and its socket color have different meanings. In particular, attribute G is generic and socket color G is green. Keep hybrid and transfigured names, levels with a maximum suffix, quality, corruption, built-in supports and socketed Abyss jewel effects. Preserve unknown positions as unknown.
- Use the flask's horizontal coordinate for its slot, including tinctures. Older Members snapshots may have classified equipped flasks as inventory. Only recover a recognized slot when its ID and slot match equipped data from the same snapshot. Never infer equipment from a flask base type or from the position in an inventory array.

## Public profiles

Directory uses saved build fields only. Migration `0113` filters both current and historical public responses in the database. It leaves the original Members snapshots intact. Older public snapshots can lack flask slots, gem levels or Bloodline details when those were only available in private data. Character sync saves the Bloodline value in `passive_tree.alternateAscendancy` so public tree links can use it without the original character payload. The [security checklist](security-checklist.md) covers the public response tests.

## Repeatable checks

The [Path of Building importer](https://github.com/PathOfBuildingCommunity/PathOfBuilding/blob/55021d35f0c4c60a34a5abc3408966fe219a4174/src/Classes/ImportTab.lua) is a useful cross-check for historical fields and socket indexing. Use the same revision for both sample checks. Keep upstream files outside version control.

| Input | Check |
| --- | --- |
| [Sample character](https://github.com/PathOfBuildingCommunity/PathOfBuilding/blob/55021d35f0c4c60a34a5abc3408966fe219a4174/spec/System/SampleCharacter.json) | Compare the presentation from the raw item and from the normalized item without raw data. The 14 equipped items and 11 jewels contain 138 nonempty modifier lines, 45 properties and 21 sockets. Check all 20 gem positions and levels, including 17 marked as maximum, and one empty socket. |
| [Generated modifier tables](https://github.com/PathOfBuildingCommunity/PathOfBuilding/tree/55021d35f0c4c60a34a5abc3408966fe219a4174/src/Data) | Extract the first quoted string from numeric trade hash entries in the top-level Mod tables, excluding Cache, Scalability, Map and FoulbornMap. Pass each through structured explicit modifier normalization and rendering. The 17,243 distinct plain strings check text preservation. They do not establish coverage of all possible provider payloads. |

Check the 748 crafting recipes in ModMaster separately. Join each recipe's lines as a single crafted modifier and verify that all 974 lines retain their order and flags.

Use synthetic regression cases in `src/lib/item-presentation.test.ts`, `supabase/functions/_shared/poe1-character-profile.test.ts` and `tests/e2e/poe1-item-details.spec.ts`. Check the PoE2 cases when changing shared helpers. New snapshots need the updated character sync for complete saved fields. Missing details in older snapshots remain unavailable when no matching raw data exists.
