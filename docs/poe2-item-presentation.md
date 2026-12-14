# PoE2 item details

Members and Directory share the formatter in `src/lib/item-presentation.ts`. Character sync projects provider data into display fields in `supabase/functions/_shared/poe2-character-profile.ts`. Use [GGG's Item reference](https://www.pathofexile.com/developer/docs/reference#type-Item) for the current schema. Older character responses can contain additional fields or plain strings in place of structured modifiers.

## Display rules

- Split multiline modifiers before rendering. Keep each line's flags. A desecrated item flag alone cannot identify a specific affix. Accept both flagged modifiers and the legacy `desecratedMods` array. Match copies across sources one at a time so repeated rolls survive.
- Classify annotations and embedded Bonded prefixes before decoding keyword labels and style wrappers. Render the result as text. [Path of Building's text handling](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/3d6df1a6600976d50131baa5698e606f31e51db5/src/Modules/Common.lua#L1106-L1112) illustrates the wrapper syntax. Keep indexed property placeholders until value substitution.
- Show [Bonded effects](https://poe2db.tw/us/Bonded_Modifiers) separately and label them conditional. The popup makes no assumption about activation. Keep utility effects on flasks and charms alongside their other modifiers.
- Use socket positions when supplied. An equipment grant can also appear as a nested skill. Suppress that copy only if it has no ID or socket position, is not a support and exactly matches the skill named in a grant after removing its level prefix.
- Keep [support requirements](https://poe2db.tw/us/Support_Gem_Requirements) with the corresponding support. Preserve requirement suffixes, weapon alternatives, skill descriptions and all nonempty gem pages in source order. The gem color for value code 25 is based on observed grants.

## Snapshot boundaries

Members can recover details from raw items in the selected snapshot by ID. For PoE2 skills without IDs, require a unique match on type, icon, the first five properties and the set of support names including repetitions. The older sync sorted supports and truncated properties. Ambiguous matches retain the saved details.

Directory uses only projected data. Select nested fields individually during sync and verify that public responses exclude IDs, notes, inventory and raw payloads. A frontend update can decode stored text. Missing public fields require an updated character sync and a new snapshot. Historical snapshots remain unchanged.

## Reference checks

Use the pinned sources below when changing the formatter. Keep downloaded data outside version control and use synthetic cases in automated tests.

| Source | Check |
| --- | --- |
| [GGG passive tree export](https://github.com/grindinggear/poe2-skilltree-export/blob/73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18/data.json) | Walk JSON string values for keyword links and style wrappers. The sample contains 11,530 links with 695 distinct spellings. Compare all 740 page stats across 120 embedded skills before and after projection. |
| [Anonymized character fixture](https://github.com/joshsymonds/savecraft.gg/blob/e57b52dd1b91a5da5a81d61f85abf8a7a46f0108/plugins/poe2/testdata/ggg-poe2-character-real.json) | Compare the raw and projected models for 16 equipment items, five jewels and 16 skills. Expect 123 modifier lines including 14 legacy desecrated lines, 10 equipment occupants, four separate grants, 45 supports, 11 empty support sockets and 71 stats across 19 nonempty pages. |
| [Path of Building modifier tables](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/3d6df1a6600976d50131baa5698e606f31e51db5/src/Data) | Extract the first quoted string of each numeric trade hash entry in ModCharm, ModCorrupted, ModFlask, ModItem, ModItemExclusive, ModJewel, ModRunes and ModVeiled. All 8,781 distinct plain strings should survive as explicit text. This checks text preservation only. |

These samples cannot establish coverage of every item or future game patch. The automated regressions live in `src/lib/item-presentation.test.ts`, `supabase/functions/_shared/poe2-character-profile.test.ts`, `supabase/tests/028_public_poe2_character_builds.sql` and `tests/e2e/poe2-profile.spec.ts`. Run the PoE1 item browser cases alongside PoE2 when changing shared formatting.
