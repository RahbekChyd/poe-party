BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(26);

INSERT INTO auth.users (id, email) VALUES
  ('29100000-0000-0000-0000-000000000001', 'poe1-owner@example.invalid'),
  ('29100000-0000-0000-0000-000000000002', 'poe1-viewer@example.invalid');
INSERT INTO public.users (id, poe_account_name) VALUES
  ('29100000-0000-0000-0000-000000000001', 'ProfileOwner#2901'),
  ('29100000-0000-0000-0000-000000000002', 'DirectoryViewer#2902');
INSERT INTO public.groups (id, name, invite_code, game, league, created_by) VALUES
  ('29200000-0000-0000-0000-000000000001', 'Build owners', 'owner-29', 'poe1', 'Standard',
    '29100000-0000-0000-0000-000000000001'),
  ('29200000-0000-0000-0000-000000000002', 'Directory viewers', 'views-29', 'poe1', 'Standard',
    '29100000-0000-0000-0000-000000000002');
INSERT INTO public.group_members (group_id, user_id, role)
SELECT id, created_by, 'admin' FROM public.groups WHERE id::text LIKE '29200000-%';

INSERT INTO public.characters (id, user_id, group_id, poe_character_id, name, league, class, raw_data)
VALUES ('29300000-0000-0000-0000-000000000001', '29100000-0000-0000-0000-000000000001',
  '29200000-0000-0000-0000-000000000001', 'fixture-poe1-character', 'BuildFixture', 'Standard', 'Witch', '{}');
INSERT INTO public.character_profile_snapshots (
  id, user_id, group_id, character_id, character_name, league, visibility, last_synced_at,
  gear, inventory, jewels, passive_tree, atlas_tree, raw_character, raw_league_account
) VALUES (
  '29400000-0000-0000-0000-000000000001', '29100000-0000-0000-0000-000000000001',
  '29200000-0000-0000-0000-000000000001', '29300000-0000-0000-0000-000000000001',
  'BuildFixture', 'Standard', 'public', now() - interval '24 hours',
  '[{"id":"gear-id","note":"gear-note","slot":"Helm","name":"Earlier Helm",
    "properties":[{"name":"Armour","values":["120"],"valueColors":[1],"displayMode":0}],
    "explicitMods":["Life"],"explicitModFlags":[{"fractured":true}],
    "sockets":[{"group":0,"color":"B"},{"group":0,"color":"R"}],
    "socketedItems":[{"id":"gem-id","note":"gem-note","typeLine":"Spell","socket":0,"level":20},
      {"id":"support-id","note":"support-note","typeLine":"Support","socket":1,"support":true}]}]',
  '[{"id":"inventory-id","note":"inventory-note"}]',
  '[{"id":"jewel-id","note":"jewel-note","typeLine":"Cobalt Jewel","implicitMods":["Mana"],
    "socketedItems":[{"id":"eye-id","note":"eye-note","abyssJewel":true,"modifiers":["Armour"]}]}]',
  '{"hashes":[42,84],"hashesEx":[],"masteryEffects":[],"alternateAscendancy":"Oshabi",
    "url":"https://www.pathofexile.com/fullscreen-passive-skill-tree/3.30.0/AAAABgMAAgAqAFQAAA?accountName=PrivateOwner&characterName=PrivateCharacter&realm=pc",
    "private":"passive-extra"}',
  '{"hashes":[101,-1,42.5,65536,"123",null,false,{"private":"node"},[42],202],"league":"Standard",
    "url":"https://www.pathofexile.com/fullscreen-atlas-skill-tree/AAAABgAAAgBlAMoAAA?accountName=PrivateOwner&characterName=PrivateCharacter",
    "private":"atlas-extra","account":{"note":"private"}}',
  '{"realm":"pc","private":"character"}', '{"private":"league-account"}'
);

-- Save the historical row's ID before syncing a different item today.
CREATE TEMP TABLE earlier_snapshot AS
SELECT id FROM public.character_profile_daily_snapshots WHERE profile_id = '29400000-0000-0000-0000-000000000001';
GRANT SELECT ON earlier_snapshot TO anon, authenticated;
UPDATE public.character_profile_snapshots
SET gear = jsonb_set(gear, '{0,name}', '"Current Helm"'), last_synced_at = now()
WHERE id = '29400000-0000-0000-0000-000000000001';

CREATE FUNCTION pg_temp.safe_poe1_build(p JSONB, expected_name TEXT) RETURNS BOOLEAN LANGUAGE sql AS $$
  SELECT p->'raw_character' = '{}'::jsonb AND p->'raw_league_account' = '{}'::jsonb
    AND p->'inventory' = '[]'::jsonb
    AND p->'gear' = jsonb_build_array(jsonb_build_object('name', expected_name) || '{
      "slot":"Helm","properties":[{"name":"Armour","values":["120"],"valueColors":[1],"displayMode":0}],
      "explicitMods":["Life"],"explicitModFlags":[{"fractured":true}],
      "sockets":[{"group":0,"color":"B"},{"group":0,"color":"R"}],
      "socketedItems":[{"typeLine":"Spell","socket":0,"level":20},
        {"typeLine":"Support","socket":1,"support":true}]}'::jsonb)
    AND p->'jewels' = '[{"typeLine":"Cobalt Jewel","implicitMods":["Mana"],
      "socketedItems":[{"abyssJewel":true,"modifiers":["Armour"]}]}]'::jsonb
    AND p->'passive_tree' = '{"hashes":[42,84],"hashesEx":[],"masteryEffects":[],"alternateAscendancy":"Oshabi",
      "url":"https://www.pathofexile.com/fullscreen-passive-skill-tree/3.30.0/AAAABgMAAgAqAFQAAA"}'::jsonb
    AND p->'atlas_tree' = '{"hashes":[101,202],"league":"Standard",
      "url":"https://www.pathofexile.com/fullscreen-atlas-skill-tree/AAAABgAAAgBlAMoAAA"}'::jsonb;
$$;

SELECT ok(public.project_public_passives('{"url":"https://example.invalid/other"}')->>'url' IS NULL
  AND public.project_public_poe1_atlas('{"url":"https://www.pathofexile.com.example.invalid/atlas-skill-tree/path"}')->>'url' IS NULL,
  'only official tree links are shared');
SELECT is(public.project_public_poe1_atlas('{}'::jsonb)->'hashes', '[]'::jsonb,
  'older profiles without an Atlas tree still return an empty node list');
SELECT is(public.project_public_passives('{
    "specialisations":{"set2":[22],"set3":[33,{"note":"hidden"}],"other":[44]},
    "jewelData":[{"socketIndex":3,"subgraphNodeIds":[1,2],"subgraphGroupIds":[3],"note":"private"}]
  }'::jsonb), '{
    "specialisations":{"set2":[22],"set3":[33]},
    "jewelData":[{"socketIndex":3,"subgraphNodeIds":[1,2],"subgraphGroupIds":[3]}]
  }'::jsonb, 'passive projection retains weapon sets and cluster nodes without unrelated values');

SET LOCAL ROLE anon;
SELECT ok(NOT has_function_privilege('public.project_public_passives(jsonb)', 'execute'),
  'anonymous viewers cannot invoke the passive tree helper directly');
SELECT ok(NOT has_function_privilege('public.project_public_poe1_atlas(jsonb)', 'execute'),
  'anonymous viewers cannot invoke the Atlas projection helper directly');
SELECT is((SELECT p.passive_tree FROM public.get_public_build_profile_preview(
  '29400000-0000-0000-0000-000000000001') p),
  (SELECT p.passive_tree FROM public.get_public_character_detail_preview(
  '29400000-0000-0000-0000-000000000001') p),
  'build-only previews return the same sanitized passive link and fields as Directory');
SELECT ok((SELECT pg_temp.safe_poe1_build(to_jsonb(p), 'Current Helm')
  FROM public.get_public_character_detail_preview('29400000-0000-0000-0000-000000000001') p),
  'anonymous current preview retains normalized gear and both trees without private data');
SELECT ok((SELECT pg_temp.safe_poe1_build(to_jsonb(p), 'Earlier Helm')
  FROM public.get_public_character_daily_snapshot_detail_preview(
    '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot)) p),
  'anonymous daily preview redacts the selected historical build');

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '29100000-0000-0000-0000-000000000002', true);
SELECT ok(NOT has_function_privilege('public.project_public_passives(jsonb)', 'execute'),
  'authenticated viewers cannot invoke the passive tree helper directly');
SELECT ok(NOT has_function_privilege('public.project_public_poe1_atlas(jsonb)', 'execute'),
  'authenticated viewers cannot invoke the Atlas projection helper directly');
SELECT is((SELECT p.passive_tree FROM public.get_public_build_profile(
  '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001') p),
  (SELECT p.passive_tree FROM public.get_public_character_detail(
  '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001') p),
  'signed-in build-only responses also exclude private passive link context');
SELECT ok((SELECT pg_temp.safe_poe1_build(to_jsonb(p), 'Current Helm')
  FROM public.get_public_character_detail(
    '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001') p),
  'a viewer from a different PoE1 group in the same league sees a redacted current build');
SELECT ok((SELECT pg_temp.safe_poe1_build(to_jsonb(p), 'Earlier Helm')
  FROM public.get_public_character_daily_snapshot_detail(
    '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot)) p),
  'the same Directory viewer sees a redacted daily build');
SELECT is((SELECT count(*) FROM public.get_public_character_detail(
  '29200000-0000-0000-0000-000000000001', '29400000-0000-0000-0000-000000000001')), 0::bigint,
  'the viewer cannot claim membership in the owner group for current detail');
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail(
  '29200000-0000-0000-0000-000000000001', '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot))), 0::bigint,
  'the viewer cannot claim membership in the owner group for daily detail');
SELECT is((SELECT count(*) FROM public.character_profile_snapshots
  WHERE id = '29400000-0000-0000-0000-000000000001'), 0::bigint, 'the viewer cannot read the private source profile');
SELECT is((SELECT count(*) FROM public.character_profile_daily_snapshots
  WHERE id = (SELECT id FROM earlier_snapshot)), 0::bigint, 'the viewer cannot read the private historical source');

RESET ROLE;
UPDATE public.character_profile_daily_snapshots SET visibility = 'group_only' WHERE id = (SELECT id FROM earlier_snapshot);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail(
  '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot))), 0::bigint,
  'a public profile does not expose a group-only day through Directory');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail_preview(
  '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot))), 0::bigint,
  'a public profile does not expose a group-only day through preview');

RESET ROLE;
UPDATE public.character_profile_daily_snapshots SET visibility = 'public' WHERE id = (SELECT id FROM earlier_snapshot);
UPDATE public.character_profile_snapshots SET visibility = 'group_only' WHERE id = '29400000-0000-0000-0000-000000000001';
SELECT is((SELECT visibility FROM public.character_profile_daily_snapshots WHERE id = (SELECT id FROM earlier_snapshot)),
  'public', 'the historical day still carries public visibility when the current profile becomes private');
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.get_public_character_detail_preview(
  '29400000-0000-0000-0000-000000000001')), 0::bigint, 'a group-only profile has no anonymous preview');
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail_preview(
  '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot))), 0::bigint,
  'a group-only profile hides previously public daily previews');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.get_public_character_detail(
  '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001')), 0::bigint,
  'a group-only profile is hidden in signed-in Directory');
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail(
  '29200000-0000-0000-0000-000000000002', '29400000-0000-0000-0000-000000000001', (SELECT id FROM earlier_snapshot))), 0::bigint,
  'a group-only profile hides previously public days in signed-in Directory');

SELECT set_config('request.jwt.claim.sub', '29100000-0000-0000-0000-000000000001', true);
SELECT ok((SELECT raw_character->>'private' = 'character' AND raw_league_account->>'private' = 'league-account'
    AND inventory #>> '{0,id}' = 'inventory-id' AND gear #>> '{0,socketedItems,0,note}' = 'gem-note'
    AND atlas_tree->>'private' = 'atlas-extra'
  FROM public.character_profile_snapshots WHERE id = '29400000-0000-0000-0000-000000000001'),
  'Members retains the original current raw data, inventory and socket notes');
SELECT ok((SELECT raw_character->>'private' = 'character' AND raw_league_account->>'private' = 'league-account'
    AND inventory #>> '{0,id}' = 'inventory-id' AND jewels #>> '{0,socketedItems,0,id}' = 'eye-id'
  FROM public.character_profile_daily_snapshots WHERE id = (SELECT id FROM earlier_snapshot)),
  'Members retains the original historical raw data, inventory and nested item IDs');

SELECT * FROM finish();
ROLLBACK;
