BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(8);

INSERT INTO auth.users (id, email)
VALUES ('28100000-0000-0000-0000-000000000001', 'poe2-build-owner@example.invalid');
INSERT INTO public.users (id, poe_account_name)
VALUES ('28100000-0000-0000-0000-000000000001', 'BuildOwner#2222');
INSERT INTO public.groups (id, name, invite_code, game, league, created_by) VALUES
  ('28200000-0000-0000-0000-000000000001', 'PoE2 builds', 'build-poe2', 'poe2', 'Standard',
    '28100000-0000-0000-0000-000000000001'),
  ('28200000-0000-0000-0000-000000000002', 'PoE1 builds', 'build-poe1', 'poe1', 'Standard',
    '28100000-0000-0000-0000-000000000001');
INSERT INTO public.group_members (group_id, user_id, role)
SELECT id, created_by, 'admin' FROM public.groups WHERE id::text LIKE '28200000-%';
INSERT INTO public.characters (id, user_id, group_id, poe_character_id, name, league, class, raw_data)
VALUES ('28300000-0000-0000-0000-000000000001', '28100000-0000-0000-0000-000000000001',
  '28200000-0000-0000-0000-000000000001', 'fixture-poe2-character', 'Build Character', 'Standard', 'Duelist', '{}');
INSERT INTO public.character_profile_snapshots (
  id, user_id, group_id, character_id, character_name, visibility,
  gear, inventory, jewels, passive_tree, atlas_tree, raw_character, raw_league_account
) VALUES (
  '28400000-0000-0000-0000-000000000001', '28100000-0000-0000-0000-000000000001',
  '28200000-0000-0000-0000-000000000001', '28300000-0000-0000-0000-000000000001', 'Build Character', 'public',
  '[{"id":"skill-id","note":"skill-note","slot":"Skill","typeLine":"Whirling Assault",
    "sockets":[{"type":"gem","item":"supportgem","group":0,"color":null}],
    "properties":[{"name":"Level","values":["16"],"valueColors":[1]}],
    "requirements":[{"name":"Level","values":["42"],"suffix":"(gem)"}],
    "skillDescription":"Strike twice.",
    "skillPages":[{"name":"Strike","properties":[{"name":"Cost","values":["8 Mana"]}],"stats":["Hits twice"]}],
    "socketedItems":[{"id":"support-id","note":"support-note","typeLine":"Martial Tempo","socket":0,
      "supportGemRequirements":[{"name":"+5 Dex","values":["(5)"]}]}]}]',
  '[{"id":"inventory-id"}]', '[{"id":"jewel-id","note":"jewel-note","typeLine":"Emerald",
    "explicitMods":["Increased damage"],"explicitModFlags":[{"desecrated":true}],
    "doubleCorrupted":true,"desecratedMods":["Increased armour"]}]',
  '{"specialisations":{"set2":[104]}}', '{"private":"atlas"}', '{"private":"character"}', '{"private":"account"}'
);
CREATE TEMP TABLE fixture_daily AS SELECT id FROM public.character_profile_daily_snapshots;
GRANT SELECT ON fixture_daily TO anon, authenticated;

CREATE FUNCTION pg_temp.is_public_poe2_build(p JSONB) RETURNS BOOLEAN LANGUAGE sql AS $$
  SELECT p->'gear' = '[{"slot":"Skill","typeLine":"Whirling Assault",
    "sockets":[{"type":"gem","item":"supportgem","group":0,"color":null}],
    "properties":[{"name":"Level","values":["16"],"valueColors":[1]}],
    "requirements":[{"name":"Level","values":["42"],"suffix":"(gem)"}],
    "skillDescription":"Strike twice.",
    "skillPages":[{"name":"Strike","properties":[{"name":"Cost","values":["8 Mana"]}],"stats":["Hits twice"]}],
    "socketedItems":[{"typeLine":"Martial Tempo","socket":0,
      "supportGemRequirements":[{"name":"+5 Dex","values":["(5)"]}]}]}]'::jsonb
    AND p->'jewels' = '[{"typeLine":"Emerald","socketedItems":[],
      "explicitMods":["Increased damage"],"explicitModFlags":[{"desecrated":true}],
      "doubleCorrupted":true,"desecratedMods":["Increased armour"]}]'::jsonb
    AND p->'passive_tree' = '{"specialisations":{"set2":[104]}}'::jsonb
    AND p->'inventory' = '[]'::jsonb AND p->'atlas_tree' = '{}'::jsonb
    AND p->'raw_character' = '{}'::jsonb AND p->'raw_league_account' = '{}'::jsonb;
$$;

SET LOCAL ROLE anon;
SELECT ok(NOT has_function_privilege('public.project_public_poe2_items(jsonb)', 'execute'), 'projection helper is private');
SELECT ok((SELECT pg_temp.is_public_poe2_build(to_jsonb(p))
  FROM public.get_public_character_detail_preview('28400000-0000-0000-0000-000000000001') p),
  'anonymous current build exposes normalized skills and passives without item notes or raw data');
SELECT ok((SELECT pg_temp.is_public_poe2_build(to_jsonb(p)) FROM public.get_public_character_daily_snapshot_detail_preview(
  '28400000-0000-0000-0000-000000000001', (SELECT id FROM fixture_daily)) p),
  'anonymous daily build also projects safe fields');

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '28100000-0000-0000-0000-000000000001', true);
SELECT ok((SELECT pg_temp.is_public_poe2_build(to_jsonb(p)) FROM public.get_public_character_detail(
  '28200000-0000-0000-0000-000000000001', '28400000-0000-0000-0000-000000000001') p),
  'signed-in Directory has the same safe build projection');
SELECT ok((SELECT pg_temp.is_public_poe2_build(to_jsonb(p)) FROM public.get_public_character_daily_snapshot_detail(
  '28200000-0000-0000-0000-000000000001', '28400000-0000-0000-0000-000000000001', (SELECT id FROM fixture_daily)) p),
  'signed-in daily Directory has the same safe build projection');
SELECT is((SELECT count(*) FROM public.get_public_character_detail(
  '28200000-0000-0000-0000-000000000002', '28400000-0000-0000-0000-000000000001')), 0::bigint,
  'a same-name league from another game cannot read through the signed-in route');

RESET ROLE;
UPDATE public.groups SET game = 'poe1' WHERE id = '28200000-0000-0000-0000-000000000001';
SET LOCAL ROLE anon;
SELECT ok((SELECT pg_temp.is_public_poe2_build(to_jsonb(p))
  FROM public.get_public_character_detail_preview('28400000-0000-0000-0000-000000000001') p),
  'stored PoE2 build remains redacted when the workspace changes games');
RESET ROLE;
UPDATE public.character_profile_snapshots SET visibility = 'group_only'
WHERE id = '28400000-0000-0000-0000-000000000001';
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.get_public_character_daily_snapshot_detail_preview(
  '28400000-0000-0000-0000-000000000001', (SELECT id FROM fixture_daily))), 0::bigint,
  'switching the current profile to group-only hides the daily profile');

SELECT * FROM finish();
ROLLBACK;
