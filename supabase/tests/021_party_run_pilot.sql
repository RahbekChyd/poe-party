BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

CREATE FUNCTION pg_temp.pilot_log(p_shift_seconds INTEGER DEFAULT 0, p_level INTEGER DEFAULT 83)
RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('version', 1, 'source', 'client_log', 'maps', jsonb_agg(map ORDER BY map_id))
  FROM (
    SELECT map_id, jsonb_build_object(
      'area', 'MapWorldsStrand', 'area_level', p_level,
      'visits', jsonb_agg(jsonb_build_object(
        'started_at', to_char(started_at + make_interval(secs => p_shift_seconds), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'ended_at', to_char(started_at + make_interval(secs => p_shift_seconds + 60), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      ) ORDER BY started_at)
    ) AS map
    FROM (VALUES
      (1, TIMESTAMP '2026-01-05 13:01:00'), (1, TIMESTAMP '2026-01-05 13:03:00'),
      (2, TIMESTAMP '2026-01-05 13:05:00')
    ) AS visits(map_id, started_at)
    GROUP BY map_id
  ) maps;
$$;

INSERT INTO auth.users (id, email) VALUES
  ('1b000000-0000-0000-0000-000000000001', 'pilot-admin@example.invalid'),
  ('1b000000-0000-0000-0000-000000000002', 'pilot-viewer@example.invalid'),
  ('1b000000-0000-0000-0000-000000000003', 'pilot-outsider@example.invalid');
INSERT INTO public.users (id, poe_account_name) VALUES
  ('1b000000-0000-0000-0000-000000000001', 'PilotAdmin#0001'),
  ('1b000000-0000-0000-0000-000000000002', 'PilotViewer#0002'),
  ('1b000000-0000-0000-0000-000000000003', 'PilotOutsider#0003');
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('2b000000-0000-0000-0000-000000000001', 'Pilot Test Party', 'pilot901',
    '1b000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test', false),
  ('2b000000-0000-0000-0000-000000000002', 'Unrelated Test Party', 'pilot902',
    '1b000000-0000-0000-0000-000000000003', 'poe1', 'Trade Test', false);
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('2b000000-0000-0000-0000-000000000001', '1b000000-0000-0000-0000-000000000001', 'admin'),
  ('2b000000-0000-0000-0000-000000000001', '1b000000-0000-0000-0000-000000000002', 'viewer'),
  ('2b000000-0000-0000-0000-000000000002', '1b000000-0000-0000-0000-000000000003', 'admin');

INSERT INTO public.party_run_sessions (id, group_id, game, league, recorder_id, participant_ids,
  started_at, finished_at, status, review_summary, reviewed_at)
VALUES (
  '4b000000-0000-0000-0000-000000000003', '2b000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  '1b000000-0000-0000-0000-000000000001', ARRAY['1b000000-0000-0000-0000-000000000001']::UUID[],
  '2026-01-05T14:00:00Z', '2026-01-05T14:10:00Z', 'completed',
  '{"version": 1, "source": "manual", "reported_map_count": 2, "reported_minutes": 10}', '2026-01-05T14:11:00Z'
);

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_pilot_assessments', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.party_run_weekly_groups', 'INSERT')
  AND NOT has_function_privilege('anon', 'public.get_party_run_weekly(UUID,DATE)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.get_party_run_pilot(UUID)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.count_party_run_candidate_maps(JSONB,JSONB)', 'EXECUTE'),
  'Only scoped authenticated RPCs expose private pilot data');

SELECT is(public.count_party_run_candidate_maps(pg_temp.pilot_log(), pg_temp.pilot_log(15)), 2,
  'Re-entries count once while two distinct instances of one map layout remain separate');
SELECT is(public.count_party_run_candidate_maps(pg_temp.pilot_log(), pg_temp.pilot_log(60)), 0,
  'A departure touching an arrival does not overlap');
SELECT is(public.count_party_run_candidate_maps(pg_temp.pilot_log(), pg_temp.pilot_log(15, 82)), 0,
  'Known mismatched map levels do not match');
SELECT is(public.count_party_run_candidate_maps(pg_temp.pilot_log(), jsonb_set(pg_temp.pilot_log(), '{maps}',
  jsonb_build_array(jsonb_set(pg_temp.pilot_log()->'maps'->0, '{visits}',
    pg_temp.pilot_log()->'maps'->0->'visits' || pg_temp.pilot_log()->'maps'->1->'visits')))), 0,
  'An ambiguous map matching two instances does not count in either direction');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000001', true);

SELECT is((public.import_party_run_session('2b000000-0000-0000-0000-000000000001',
  '4b000000-0000-0000-0000-000000000001', '2026-01-05T13:00:00Z', '2026-01-05T13:08:00Z', pg_temp.pilot_log())).id,
  '4b000000-0000-0000-0000-000000000001'::UUID, 'The pilot works with an existing log recap');
SELECT lives_ok($$ SELECT public.import_party_run_session('2b000000-0000-0000-0000-000000000001',
  '4b000000-0000-0000-0000-000000000002', '2026-01-05T13:00:00Z', '2026-01-05T13:10:00Z', pg_temp.pilot_log()) $$,
  'A different import window can create a second recap of the same play');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001')->>'opted_in', 'false',
  'A workspace starts opted out');
SELECT throws_ok($$ SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000001', 2) $$,
  '55000', 'Enable weekly scoring and classify a run with teammates first', 'Scoring needs explicit opt-in');
SELECT lives_ok($$ SELECT public.set_party_run_weekly_opt_in('2b000000-0000-0000-0000-000000000001', true) $$,
  'A workspace admin can opt in');
SELECT throws_ok($$ SELECT public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-06') $$,
  '22023', 'Choose a Monday for the UTC week', 'Non-Monday week selectors fail safely');
SELECT throws_ok($$ SELECT public.save_party_run_classification('4b000000-0000-0000-0000-000000000003', 16, 'Mapping', 2) $$,
  '55000', 'A completed client log recap is required', 'Manual-only recaps are not classified as logged');
SELECT throws_ok($$ SELECT public.save_party_run_classification('4b000000-0000-0000-0000-000000000001', 16, ' ', 2) $$,
  '22023', 'Enter a map tier, activity and party size', 'Blank activity is rejected');
SELECT lives_ok($$ SELECT public.save_party_run_classification('4b000000-0000-0000-0000-000000000001', 16, ' Mapping ', 2) $$,
  'Recorder can classify a log recap');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'activity', 'Mapping',
  'Classification trims surrounding whitespace');
SELECT is(public.get_party_run_session('4b000000-0000-0000-0000-000000000001')->>'id',
  '4b000000-0000-0000-0000-000000000001', 'A workspace member can open a scoped recap directly');
SELECT is(jsonb_array_length(public.list_party_run_classifications('2b000000-0000-0000-0000-000000000001')), 1,
  'Classification list contains only classified current workspace runs');
SELECT throws_ok($$ SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000001', 3) $$,
  '22023', 'Enter a shared map tally within the saved log count', 'A tally cannot exceed the recorded maps');
SELECT lives_ok($$ SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000001', 2) $$,
  'The recorder submits a manual shared-map tally');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-05')->>'maps', '0',
  'An unconfirmed tally contributes no maps');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-05')
  ->'pending_session_ids'->>0, '4b000000-0000-0000-0000-000000000001', 'The pending run is returned for its week');
SELECT throws_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2, 'forged') $$,
  '42501', 'A different teammate must confirm this run', 'A recorder cannot self-confirm');

SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000002', true);
SELECT throws_ok($$ SELECT public.set_party_run_weekly_opt_in('2b000000-0000-0000-0000-000000000001', false) $$,
  '42501', 'Only a workspace admin can change weekly scoring', 'A viewer cannot opt the workspace out');
SELECT throws_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2, 'forged') $$,
  '42501', 'Save your own teammate log before confirming', 'A distinct member still needs their own log');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4b000000-0000-0000-0000-000000000001', pg_temp.pilot_log(15)) $$,
  'A viewer can save their own overlapping log');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001')->>'shared_this_week', 'true',
  'The first saved shared recap qualifies in the contribution save week');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'candidate_maps', '2',
  'The candidate count is recomputed from the two stored logs');
SELECT throws_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2, 'stale') $$,
  '22023', 'Review the current tally and log before confirming', 'A stale evidence revision is rejected');
SELECT set_config('test.party_run_revision', public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'revision', true);
SELECT lives_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2,
  current_setting('test.party_run_revision')) $$, 'A distinct currently enrolled member confirms matching evidence');
SELECT lives_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2,
  current_setting('test.party_run_revision')) $$, 'An identical confirmation retry is harmless');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-05')->>'maps', '2',
  'A confirmed tally is included once in the run week');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-12')->>'maps', '0',
  'A confirmed tally is excluded from a different run week');

SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000001', true);
SELECT lives_ok($$ SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000001', 2) $$,
  'A recorder retry does not remove a confirmed tally');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'confirmed',
  'The retry keeps the original confirmation');
SELECT public.save_party_run_classification('4b000000-0000-0000-0000-000000000002', 16, 'Mapping', 2);
SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000002', 2);
SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000002', true);
SELECT public.save_party_run_contribution('4b000000-0000-0000-0000-000000000002', pg_temp.pilot_log(15));
SELECT throws_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000002', 2,
  public.get_party_run_pilot('4b000000-0000-0000-0000-000000000002')->>'revision') $$,
  '55000', 'An overlapping run already counts toward this workspace total', 'Overlapping recaps cannot score twice');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4b000000-0000-0000-0000-000000000001', pg_temp.pilot_log(25)) $$,
  'A teammate can replace their log');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'pending',
  'Replacement invalidates earlier confirmation');
SELECT throws_ok($$ SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2,
  current_setting('test.party_run_revision')) $$, '22023', 'Review the current tally and log before confirming',
  'The old confirmation request cannot attach to new evidence');
SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2,
  public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'revision');

RESET ROLE;
DELETE FROM public.group_members WHERE group_id = '2b000000-0000-0000-0000-000000000001'
  AND user_id = '1b000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001') $$,
  '42501', 'Party run tracking is unavailable', 'A removed member loses access to scores and classification');
SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000001', true);
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-05')->>'maps', '0',
  'A removed confirmer immediately ceases to count');

RESET ROLE;
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('2b000000-0000-0000-0000-000000000001', '1b000000-0000-0000-0000-000000000002', 'viewer');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000002', true);
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'pending',
  'Rejoining does not reinstate the old approval');
SELECT public.confirm_party_run_score('4b000000-0000-0000-0000-000000000001', 2,
  public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'revision');

RESET ROLE;
DELETE FROM public.group_members WHERE group_id = '2b000000-0000-0000-0000-000000000001'
  AND user_id = '1b000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'withdrawn',
  'A removed recorder invalidates the proposal for the workspace');
SELECT is(public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001', '2026-01-05')->>'maps', '0',
  'A removed recorder no longer contributes a score');

RESET ROLE;
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('2b000000-0000-0000-0000-000000000001', '1b000000-0000-0000-0000-000000000001', 'admin');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000001', true);
SELECT lives_ok($$ SELECT public.submit_party_run_score('4b000000-0000-0000-0000-000000000001', 2) $$,
  'A rejoined recorder must explicitly resubmit');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'pending',
  'Resubmitting requires new confirmation');
SELECT lives_ok($$ SELECT public.withdraw_party_run_score('4b000000-0000-0000-0000-000000000001') $$,
  'The recorder can withdraw an individual score');
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000001')->>'score_status', 'withdrawn',
  'Withdrawn scores are shown as withdrawn');
SELECT public.set_party_run_weekly_opt_in('2b000000-0000-0000-0000-000000000001', false);
SELECT public.set_party_run_weekly_opt_in('2b000000-0000-0000-0000-000000000001', true);
SELECT is(public.get_party_run_pilot('4b000000-0000-0000-0000-000000000002')->>'score_status', 'withdrawn',
  'Re-enabling group scoring does not reinstate earlier submissions');

SELECT set_config('request.jwt.claim.sub', '1b000000-0000-0000-0000-000000000003', true);
SELECT throws_ok($$ SELECT public.get_party_run_weekly('2b000000-0000-0000-0000-000000000001') $$,
  '42501', 'Party run tracking is unavailable', 'An unrelated workspace admin cannot read weekly totals');
SELECT is(public.list_party_run_classifications('2b000000-0000-0000-0000-000000000001'), '[]'::jsonb,
  'An unrelated workspace admin cannot read classifications');
SELECT is(public.get_party_run_session('4b000000-0000-0000-0000-000000000001'), NULL::jsonb,
  'An unrelated workspace admin receives no saved recap');

SELECT * FROM finish();
ROLLBACK;
