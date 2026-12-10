BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

CREATE FUNCTION pg_temp.ranking_id(p_kind INTEGER, p_row INTEGER)
RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('1060' || lpad(p_kind::text, 4, '0') || '-0000-0000-0000-' || lpad(p_row::text, 12, '0'))::uuid;
$$;

INSERT INTO auth.users (id, email)
SELECT pg_temp.ranking_id(1, n), 'ranking-' || n || '@example.invalid' FROM generate_series(1, 5) n;
INSERT INTO public.users (id, poe_account_name)
SELECT pg_temp.ranking_id(1, n), 'RankingFixture#' || (1000 + n) FROM generate_series(1, 5) n;
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo)
SELECT pg_temp.ranking_id(2, n), 'Private name ' || n, 'ranking' || n, pg_temp.ranking_id(1, n),
  'poe1', CASE WHEN n = 4 THEN 'Private Trade' ELSE 'Public Trade' END, false
FROM generate_series(1, 4) n;
INSERT INTO public.group_members (id, group_id, user_id, role)
SELECT pg_temp.ranking_id(3, n), pg_temp.ranking_id(2, n), pg_temp.ranking_id(1, n), 'admin'::public.group_role
FROM generate_series(1, 4) n
UNION ALL
SELECT pg_temp.ranking_id(4, n), pg_temp.ranking_id(2, n), pg_temp.ranking_id(1, 5), 'viewer'::public.group_role
FROM generate_series(1, 4) n;
INSERT INTO public.party_run_weekly_groups (group_id)
SELECT pg_temp.ranking_id(2, n) FROM generate_series(2, 4) n;

WITH fixture_runs(n, workspace, start_time, source) AS (
  VALUES (1, 1, TIMESTAMPTZ '2026-01-05T00:00:00Z', 'client_log'),
    (2, 1, TIMESTAMPTZ '2026-01-05T01:00:00Z', 'client_log'),
    (3, 1, TIMESTAMPTZ '2026-01-05T02:00:00Z', 'client_log'),
    (4, 1, TIMESTAMPTZ '2026-01-12T00:00:00Z', 'client_log'),
    (5, 1, TIMESTAMPTZ '2026-01-05T03:00:00Z', 'manual'),
    (6, 1, TIMESTAMPTZ '2026-01-05T04:00:00Z', 'client_log'),
    (7, 2, TIMESTAMPTZ '2026-01-05T01:00:00Z', 'client_log'),
    (8, 3, TIMESTAMPTZ '2026-01-05T01:00:00Z', 'client_log'),
    (9, 4, TIMESTAMPTZ '2026-01-05T01:00:00Z', 'client_log'),
    (10, 1, TIMESTAMPTZ '2026-01-05T05:00:00Z', 'client_log'),
    (11, 1, TIMESTAMPTZ '2026-01-05T06:00:00Z', 'client_log')
)
INSERT INTO public.party_run_sessions (id, group_id, game, league, recorder_id, participant_ids,
  started_at, finished_at, status, review_summary, reviewed_at)
SELECT pg_temp.ranking_id(5, n), pg_temp.ranking_id(2, workspace), 'poe1',
  CASE WHEN workspace = 4 THEN 'Private Trade' ELSE 'Public Trade' END,
  pg_temp.ranking_id(1, workspace), ARRAY[pg_temp.ranking_id(1, workspace)],
  start_time, start_time + INTERVAL '15 minutes', 'completed',
  jsonb_build_object('version', 1, 'source', source), start_time + INTERVAL '16 minutes'
FROM fixture_runs;

-- Private scoring is exercised end to end by 021_party_run_pilot.sql. These
-- seeded scores isolate the public projection from log parsing and matching.
INSERT INTO public.party_run_pilot_assessments (session_id, map_tier, activity, party_size,
  map_count, submitted_membership_id, confirmed_membership_id)
SELECT pg_temp.ranking_id(5, n), tier, activity, party_size, maps, pg_temp.ranking_id(3, workspace),
  CASE WHEN n <> 6 THEN pg_temp.ranking_id(4, workspace) END
FROM (VALUES (1, 1, 16, 'harvest', 2, 2), (2, 1, 16, 'Harvest', 2, 3), (3, 1, 15, 'Harvest', 2, 9),
  (4, 1, 16, 'Harvest', 2, 7), (5, 1, 16, 'Harvest', 2, 11), (6, 1, 16, 'Harvest', 2, 10),
  (7, 2, 16, 'Harvest', 2, 5), (8, 3, 16, 'Harvest', 2, 8), (9, 4, 16, 'Harvest', 2, 12),
  (10, 1, 16, 'Harvest', 3, 13), (11, 1, 16, 'Essence', 2, 14)
) AS scores(n, workspace, tier, activity, party_size, maps);

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_public_ranking_boards', 'INSERT')
  AND NOT has_table_privilege('anon', 'public.party_run_public_ranking_entries', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.party_run_public_ranking_entries', 'UPDATE'),
  'Only scoped functions expose entries and only operators can open boards');
SELECT ok(NOT has_function_privilege('anon', 'public.get_party_run_ranking_entry(uuid,date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.set_party_run_ranking_entry(uuid,date,text)', 'EXECUTE'),
  'Guests cannot read or change private group consent');

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Public Trade'], statement_timestamp());
RESET ROLE;

SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.list_party_run_ranking_boards()), 0::bigint,
  'The feature starts closed even when a public league is verified');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 2)::text, true);
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-05', 'Second Alias') $$,
  '55000', 'Public rankings are unavailable for this workspace and week', 'An existing pilot group cannot open a cohort');
RESET ROLE;

SET LOCAL ROLE service_role;
INSERT INTO public.party_run_public_ranking_boards (week_start, league, map_tier, party_size, activity)
VALUES ('2026-01-05', 'Public Trade', 16, 2, 'Harvest'), ('2026-01-05', 'Private Trade', 16, 2, 'Harvest'),
  ('2026-01-12', 'Public Trade', 16, 2, 'Harvest');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.list_party_run_ranking_boards()), 2::bigint,
  'Only operator-opened public league cohorts are discoverable');
SELECT is((SELECT count(*) FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 16, 2, 'Harvest')),
  0::bigint, 'Opening a board does not publish private pilot scores');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 1)::text, true);
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05', 'First Alias') $$,
  '55000', 'Public rankings are unavailable for this workspace and week', 'Public consent requires active private pilot participation');
SELECT public.set_party_run_weekly_opt_in(pg_temp.ranking_id(2, 1), true);
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05'),
  '{"can_publish": true, "public_alias": null, "available_weeks": ["2026-01-12", "2026-01-05"]}'::jsonb,
  'A current admin can see its availability and approved weeks');
SELECT lives_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05', ' First Alias ') $$,
  'An eligible admin can opt in a single UTC week with an alias');
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-06', 'First Alias') $$,
  '22023', 'Choose a Monday for the UTC week', 'Consent requires a UTC Monday');
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05', ' ') $$,
  '22023', 'Enter a public alias of 2 to 40 characters', 'Consent requires a valid public alias');

SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 5)::text, true);
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05'),
  '{"can_publish": false, "public_alias": "First Alias", "available_weeks": []}'::jsonb,
  'Members see their workspace consent with no publishing ability');
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05', NULL) $$,
  '42501', 'Only a workspace admin can change its public ranking entry', 'Only admins can withdraw a public entry');
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 2)::text, true);
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05'),
  '{"can_publish": false, "public_alias": null, "available_weeks": []}'::jsonb,
  'Outsiders cannot inspect a workspace public consent record');
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05', 'Wrong Workspace') $$,
  '42501', 'Only a workspace admin can change its public ranking entry', 'An admin cannot consent for another workspace');
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-05', 'first alias') $$,
  '23505', 'That public alias is already in use for this league and week', 'Aliases are distinct within one league and week');
SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-05', 'Second Alias');
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 4)::text, true);
SELECT throws_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 4), '2026-01-05', 'Private Alias') $$,
  '55000', 'Public rankings are unavailable for this workspace and week', 'An operator entry does not override private league protection');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT results_eq($$ SELECT * FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 16, 2, 'Harvest') $$,
  $$ VALUES ('First Alias'::text, 1::bigint, 5::bigint, 2::bigint), ('Second Alias', 1, 5, 1) $$,
  'Guests see only opted-in aggregate scores with tied ranks and exact cohort filtering');
SELECT is((SELECT count(*) FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 15, 2, 'Harvest')),
  0::bigint, 'Other cohorts stay closed even with consent for the week');
SELECT is((SELECT count(*) FROM public.list_party_run_public_rankings('Public Trade', '2026-01-12', 16, 2, 'Harvest')),
  0::bigint, 'Consent does not carry into the next week');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 1)::text, true);
SELECT public.withdraw_party_run_score(pg_temp.ranking_id(5, 1));
SELECT is((SELECT maps FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 16, 2, 'Harvest')
  WHERE public_alias = 'First Alias'), 3::bigint, 'Private score withdrawal updates public totals immediately');
SELECT public.set_party_run_weekly_opt_in(pg_temp.ranking_id(2, 1), false);
SELECT is((SELECT count(*) FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 16, 2, 'Harvest')),
  1::bigint, 'Leaving the private pilot removes public consent immediately');
SELECT public.set_party_run_weekly_opt_in(pg_temp.ranking_id(2, 1), true);
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 1), '2026-01-05')->>'public_alias',
  NULL, 'Rejoining the private pilot requires new public consent');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Different League'], statement_timestamp());
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.list_party_run_ranking_boards()), 0::bigint,
  'Removal from the trusted league catalog closes discovery');
SELECT is((SELECT count(*) FROM public.list_party_run_public_rankings('Public Trade', '2026-01-05', 16, 2, 'Harvest')),
  0::bigint, 'Removal from the trusted league catalog also closes direct board reads');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.ranking_id(1, 2)::text, true);
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-12')->'available_weeks',
  '["2026-01-05"]'::jsonb, 'A closed archived week with consent is still available for withdrawal');
SELECT lives_ok($$ SELECT public.set_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-05', NULL) $$,
  'An admin can withdraw consent after a board becomes unavailable');
SELECT is(public.get_party_run_ranking_entry(pg_temp.ranking_id(2, 2), '2026-01-05')->>'public_alias',
  NULL, 'Withdrawing deletes public consent');

SELECT * FROM finish();
ROLLBACK;
