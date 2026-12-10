BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('5a000000-0000-0000-0000-000000000001', 'loot-owner@example.invalid'),
  ('5a000000-0000-0000-0000-000000000002', 'loot-editor@example.invalid'),
  ('5a000000-0000-0000-0000-000000000003', 'loot-outsider@example.invalid');
INSERT INTO public.users (id, poe_account_name) VALUES
  ('5a000000-0000-0000-0000-000000000001', 'LootOwner#1001'),
  ('5a000000-0000-0000-0000-000000000002', 'LootEditor#1002'),
  ('5a000000-0000-0000-0000-000000000003', 'LootOutsider#1003');
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('5b000000-0000-0000-0000-000000000001', 'Loot pilot party', 'loot022',
   '5a000000-0000-0000-0000-000000000001', 'poe1', 'Private Test', false),
  ('5b000000-0000-0000-0000-000000000002', 'Other loot workspace', 'loot023',
   '5a000000-0000-0000-0000-000000000001', 'poe1', 'Private Test', false);
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('5b000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'admin'),
  ('5b000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000002', 'editor'),
  ('5b000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001', 'admin');

INSERT INTO public.party_run_sessions (
  id, group_id, recorder_id, participant_ids, game, league, status, started_at, finished_at, reviewed_at, review_summary
) VALUES (
  '5c000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001',
  '5a000000-0000-0000-0000-000000000001', ARRAY['5a000000-0000-0000-0000-000000000001']::uuid[],
  'poe1', 'Private Test', 'completed', '2026-01-11 20:00Z', '2026-01-11 20:30Z', '2026-01-11 20:35Z',
  '{"version":1,"source":"client_log","maps":[
    {"area":"MapWorldsStrand","visits":[{"started_at":"2026-01-11T20:01:00Z","ended_at":"2026-01-11T20:08:00Z"}]},
    {"area":"MapWorldsStrand","visits":[{"started_at":"2026-01-11T20:11:00Z","ended_at":"2026-01-11T20:20:00Z"}]}
  ]}'
);

INSERT INTO public.stash_snapshots (
  id, group_id, user_id, status, captured_league, started_at, completed_at, pricing_summary
) SELECT snap_id::uuid, workspace::uuid, '5a000000-0000-0000-0000-000000000001',
  'completed', 'Private Test', start_time::timestamptz, end_time::timestamptz,
  jsonb_build_object('status', 'complete', 'source', 'poe.ninja', 'version', 1,
    'pricing_league', 'Public Quote Market', 'priced_at', end_time)
FROM (VALUES
  ('5d000000-0000-0000-0000-000000000001','5b000000-0000-0000-0000-000000000001','2026-01-11 19:56Z','2026-01-11 19:58Z'),
  ('5d000000-0000-0000-0000-000000000002','5b000000-0000-0000-0000-000000000001','2026-01-11 20:31Z','2026-01-11 20:32Z'),
  ('5d000000-0000-0000-0000-000000000003','5b000000-0000-0000-0000-000000000002','2026-01-11 20:33Z','2026-01-11 20:34Z')
) fixtures(snap_id, workspace, start_time, end_time);

INSERT INTO public.snapshot_value_history (id, snapshot_id, group_id, user_id, completed_at)
SELECT replace(s.id::text, '5d', '5e')::uuid, s.id, s.group_id, s.user_id, s.completed_at
FROM public.stash_snapshots s WHERE s.user_id = '5a000000-0000-0000-0000-000000000001';

INSERT INTO public.stash_tabs (
  id, snapshot_id, group_id, user_id, poe_tab_id, name, tab_type, tab_index, contents_verified
) SELECT replace(s.id::text, '5d', '5f')::uuid, s.id, s.group_id, s.user_id,
  'a123456789', CASE WHEN s.completed_at < '2026-01-11 20:00Z' THEN 'Loot' ELSE 'Party loot' END,
  'NormalStash', 0, true
FROM public.stash_snapshots s WHERE s.user_id = '5a000000-0000-0000-0000-000000000001';

INSERT INTO public.stash_items (
  id, tab_id, group_id, user_id, poe_item_id, name, type_line, stack_size, price_chaos, raw_data
) VALUES (
  '5f000000-0000-0000-0000-000000000009','5f000000-0000-0000-0000-000000000002',
  '5b000000-0000-0000-0000-000000000001','5a000000-0000-0000-0000-000000000001',
  'fixture-orb','Chaos Orb','Chaos Orb', 80, 80, '{}'
);

CREATE FUNCTION pg_temp.try_run_value(p_before UUID, p_after UUID, p_cost NUMERIC DEFAULT 10)
RETURNS VOID LANGUAGE sql AS $$
  SELECT public.save_party_run_valuation('5c000000-0000-0000-0000-000000000001',
    p_before, p_after, ARRAY['a123456789'], p_cost);
$$;

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_valuations', 'SELECT')
  AND NOT has_function_privilege('anon', 'public.get_party_run_valuation(uuid)', 'EXECUTE'),
  'Valuations require an authorized workspace read');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', true);
SELECT is(jsonb_array_length(public.list_party_run_loot_captures('5c000000-0000-0000-0000-000000000001')->'after'),
  1, 'Only the same workspace capture is selectable after the run');
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000003') $$,
  '22023', 'Choose available captures with the same priced loot tabs and pricing method', 'Cannot link a different workspace');
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000002','5e000000-0000-0000-0000-000000000001') $$,
  '22023', 'Choose available captures with the same priced loot tabs and pricing method', 'Captures must bracket the run in order');
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002', -1) $$,
  '22023', 'Choose two captures, matching loot tabs, and nonnegative costs', 'Costs cannot be negative');
SELECT lives_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002') $$,
  'A verified empty baseline and renamed loot tab in the same quote market can be linked');
SELECT is((public.get_party_run_valuation('5c000000-0000-0000-0000-000000000001')->>'chaos_per_map')::numeric,
  35::numeric, 'Uses stack values exactly once and subtracts costs');
SELECT is((public.get_party_run_valuation('5c000000-0000-0000-0000-000000000001')->>'chaos_per_hour')::numeric,
  140::numeric, 'Divides by the full 30-minute window');
SELECT lives_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002', 100) $$,
  'An organizer may record costs in excess of loot');
SELECT is((public.get_party_run_valuation('5c000000-0000-0000-0000-000000000001')->>'net_chaos')::numeric,
  -20::numeric, 'Negative results are preserved');
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000002', true);
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002') $$,
  '22023', 'Choose available captures with the same priced loot tabs and pricing method', 'Another member cannot link the owner captures');
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000003', true);
SELECT throws_ok($$ SELECT public.get_party_run_valuation('5c000000-0000-0000-0000-000000000001') $$,
  '42501', 'Run valuation is unavailable', 'Outsiders cannot read estimates');

RESET ROLE;
UPDATE public.stash_snapshots SET captured_league = NULL WHERE id = '5d000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', true);
SELECT is(jsonb_array_length(public.list_party_run_loot_captures('5c000000-0000-0000-0000-000000000001')->'before'),
  0, 'Legacy captures without a verified stash league are ineligible');
RESET ROLE;
UPDATE public.stash_snapshots SET captured_league = 'Private Test' WHERE id = '5d000000-0000-0000-0000-000000000001';
UPDATE public.stash_snapshots SET pricing_summary = pricing_summary || '{"version":2}'
  WHERE id = '5d000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002') $$,
  '22023', 'Choose available captures with the same priced loot tabs and pricing method', 'Incompatible valuation versions cannot be paired');
RESET ROLE;
UPDATE public.stash_items SET price_chaos = NULL WHERE id = '5f000000-0000-0000-0000-000000000009';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', true);
SELECT is(jsonb_array_length(public.list_party_run_loot_captures('5c000000-0000-0000-0000-000000000001')->'after'),
  0, 'A complete quote feed does not make an unpriced selected item eligible');
RESET ROLE;
UPDATE public.stash_tabs SET contents_verified = false WHERE id = '5f000000-0000-0000-0000-000000000001';
DELETE FROM public.stash_snapshots WHERE id = '5d000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(public.list_party_run_loot_captures('5c000000-0000-0000-0000-000000000001')->'before'),
  0, 'Unverified contents cannot serve as an empty baseline');
SELECT is((public.get_party_run_valuation('5c000000-0000-0000-0000-000000000001')->>'net_chaos')::numeric,
  -20::numeric, 'Pruning raw evidence leaves saved values intact');
SELECT throws_ok($$ SELECT pg_temp.try_run_value('5e000000-0000-0000-0000-000000000001','5e000000-0000-0000-0000-000000000002') $$,
  '22023', 'Choose available captures with the same priced loot tabs and pricing method', 'Pruned evidence cannot be newly linked');

SELECT * FROM finish();
ROLLBACK;
