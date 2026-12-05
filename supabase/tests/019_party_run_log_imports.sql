BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

CREATE FUNCTION pg_temp.run_member(n INTEGER)
RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('19000000-0000-0000-0000-' || lpad(n::TEXT, 12, '0'))::UUID;
$$;

CREATE FUNCTION pg_temp.run_evidence(
  area TEXT DEFAULT 'MapWorldsStrand',
  started_at TEXT DEFAULT '2025-11-28T19:00:00Z',
  ended_at TEXT DEFAULT '2025-11-28T19:02:00Z'
)
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('version', 1, 'source', 'client_log', 'maps', jsonb_build_array(
    jsonb_build_object('area', area, 'visits', jsonb_build_array(
      jsonb_build_object('started_at', started_at, 'ended_at', ended_at)
    ))
  ));
$$;

INSERT INTO auth.users (id, email)
SELECT pg_temp.run_member(n), format('import-member-%s@example.invalid', n) FROM generate_series(1, 8) AS n;
INSERT INTO public.users (id, poe_account_name)
SELECT pg_temp.run_member(n), format('ImportMember#%s', n) FROM generate_series(1, 8) AS n;

SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('29000000-0000-0000-0000-000000000001', 'Log import party', 'runimport1', pg_temp.run_member(1), 'poe1', 'Trade Test', false),
  ('29000000-0000-0000-0000-000000000002', 'PoE2 import party', 'runimport2', pg_temp.run_member(1), 'poe2', 'Trade Test', false);
INSERT INTO public.group_members (group_id, user_id, role)
SELECT '29000000-0000-0000-0000-000000000001', pg_temp.run_member(n),
  CASE n WHEN 1 THEN 'admin' WHEN 3 THEN 'editor' ELSE 'viewer' END::public.group_role
FROM generate_series(1, 7) AS n;
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('29000000-0000-0000-0000-000000000002', pg_temp.run_member(1), 'admin');

INSERT INTO public.strategies (id, group_id, name, created_by) VALUES
  ('39000000-0000-0000-0000-000000000001', '29000000-0000-0000-0000-000000000001', 'Today setup', pg_temp.run_member(1));
UPDATE public.groups SET current_strategy_id = '39000000-0000-0000-0000-000000000001'
WHERE id = '29000000-0000-0000-0000-000000000001';

INSERT INTO public.party_run_sessions (
  id, group_id, game, league, recorder_id, participant_ids,
  started_at, finished_at, status, review_summary, reviewed_at
) VALUES (
  '49000000-0000-0000-0000-000000000004', '29000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  pg_temp.run_member(1), ARRAY[pg_temp.run_member(1), pg_temp.run_member(2), pg_temp.run_member(3),
    pg_temp.run_member(4), pg_temp.run_member(5), pg_temp.run_member(7)],
  '2025-11-28T18:59:00Z', '2025-11-28T19:10:00Z', 'completed', pg_temp.run_evidence(), now()
), (
  '49000000-0000-0000-0000-000000000005', '29000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  pg_temp.run_member(1), ARRAY[pg_temp.run_member(1), pg_temp.run_member(2)],
  '2025-11-28T18:59:00Z', '2025-11-28T19:10:00Z', 'completed',
  '{"version":1,"source":"manual","reported_map_count":2,"reported_minutes":10}', now()
), (
  '49000000-0000-0000-0000-000000000006', '29000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  pg_temp.run_member(1), ARRAY[pg_temp.run_member(1), pg_temp.run_member(2)],
  '2025-11-28T18:59:00Z', '2025-11-28T19:10:00Z', 'completed', pg_temp.run_evidence(), now()
);

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_contributions', 'SELECT'), 'Contributions require the scoped read RPC');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_contributions', 'INSERT,UPDATE'), 'Client roles have no direct contribution writes');
SELECT ok(NOT has_function_privilege('anon', 'public.import_party_run_session(uuid,uuid,timestamptz,timestamptz,jsonb)', 'EXECUTE'), 'There is no anonymous import');
SELECT ok(NOT has_function_privilege('anon', 'public.save_party_run_contribution(uuid,jsonb)', 'EXECUTE'), 'There is no anonymous contribution');
SELECT ok(NOT has_function_privilege('anon', 'public.list_party_run_contributions(uuid)', 'EXECUTE'), 'There is no anonymous report read');
SELECT ok(NOT has_function_privilege('authenticated', 'public.validate_party_run_log_import(jsonb,timestamptz,timestamptz)', 'EXECUTE'), 'The internal evidence validator is private');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(2)::TEXT, true);
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())
$$, '42501', 'Party run tracking is unavailable', 'A viewer cannot create a recap for their party');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(1)::TEXT, true);
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000002', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())
$$, '42501', 'Party run tracking is unavailable', 'PoE2 workspaces cannot import a recap');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    now(), now() + INTERVAL '1 hour', pg_temp.run_evidence())
$$, '22023', 'Choose a completed log window of up to 24 hours', 'The imported run cannot finish in the future');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-26T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())
$$, '22023', 'Choose a completed log window of up to 24 hours', 'Imports are bounded to 24 hours');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence('@From Sender: private text'))
$$, '22023', 'Invalid map area in client log recap', 'An upload cannot persist arbitrary log lines in a map area');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence() || '{"raw_log":"private text"}'::jsonb)
$$, '22023', 'Invalid party run evidence', 'An upload cannot persist unknown evidence fields');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', '{"version":1,"source":"manual","reported_map_count":2,"reported_minutes":10}')
$$, '22023', 'A client log recap is required', 'Manual recaps use the existing timed workflow');

SELECT is((public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())).status, 'completed', 'An admin can save directly from a log');
SELECT is((SELECT participant_ids FROM public.list_party_run_sessions('29000000-0000-0000-0000-000000000001')
  WHERE id = '49000000-0000-0000-0000-000000000001'), ARRAY[pg_temp.run_member(1)], 'The signed-in recorder is the first participant');
SELECT is((SELECT strategy_context FROM public.list_party_run_sessions('29000000-0000-0000-0000-000000000001')
  WHERE id = '49000000-0000-0000-0000-000000000001'), NULL::jsonb, 'Historical imports do not inherit today’s strategy');
SELECT is((public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())).id,
  '49000000-0000-0000-0000-000000000001'::UUID, 'Same-ID import is retryable');
SELECT is((public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000002',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())).id,
  '49000000-0000-0000-0000-000000000001'::UUID, 'Importing the same log window with a new ID returns the existing recap');
SELECT throws_ok($$
  SELECT public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000001',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence('MapWorldsDunes'))
$$, '22023', 'This session ID has already been used', 'A replay cannot change the saved recap');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence())
$$, '22023', 'The recorder already has a log in this run', 'The recorder cannot create a second contribution');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(3)::TEXT, true);
SELECT is((public.import_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000003',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.run_evidence())).recorder_id,
  pg_temp.run_member(3), 'An editor can import their own log');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(2)::TEXT, true);
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000005', pg_temp.run_evidence())
$$, '55000', 'This run does not have a saved client log recap', 'A manual recap cannot accept map evidence');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence('MapWorldsDunes'))
$$, '22023', 'No overlapping visits to the same map area were found', 'Overlapping times from another area are insufficient');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001',
    pg_temp.run_evidence('MapWorldsStrand', '2025-11-28T19:02:00Z', '2025-11-28T19:03:00Z'))
$$, '22023', 'No overlapping visits to the same map area were found', 'Touching time boundaries are insufficient');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001',
    pg_temp.run_evidence('MapWorldsStrand', '2025-11-28T18:58:00Z', '2025-11-28T19:01:00Z'))
$$, '22023', 'Map visits must fit within the session', 'Contributions must stay within the run window');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence()) $$,
  'A current viewer can add their own matching log');
SELECT is((SELECT participant_ids FROM public.list_party_run_sessions('29000000-0000-0000-0000-000000000001')
  WHERE id = '49000000-0000-0000-0000-000000000001'), ARRAY[pg_temp.run_member(1)],
  'A matching report leaves the original roster intact');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence()) $$,
  'Saving the same contribution again is retryable');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001',
  pg_temp.run_evidence('MapWorldsStrand', '2025-11-28T19:01:00Z', '2025-11-28T19:03:00Z')) $$,
  'A member can replace their own evidence');
SELECT is(public.list_party_run_contributions('49000000-0000-0000-0000-000000000001'),
  jsonb_build_array(jsonb_build_object('user_id', pg_temp.run_member(2),
    'summary', pg_temp.run_evidence('MapWorldsStrand', '2025-11-28T19:01:00Z', '2025-11-28T19:03:00Z'))),
  'The scoped response contains one normalized summary and its authenticated author');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(7)::TEXT, true);
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000004', pg_temp.run_evidence()) $$,
  'A preselected member can contribute even when the timed roster is full');
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(6)::TEXT, true);
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000004', pg_temp.run_evidence())
$$, '22023', 'This run already has six participants', 'A seventh member cannot add a report');

SELECT lives_ok($$
  DO $reports$
  BEGIN
    FOR member IN 3..6 LOOP
      PERFORM set_config('request.jwt.claim.sub', pg_temp.run_member(member)::TEXT, true);
      PERFORM public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence());
    END LOOP;
  END;
  $reports$;
$$, 'An import accepts up to five additional members');
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(7)::TEXT, true);
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence())
$$, '22023', 'This run already has six participants', 'Capacity includes report authors absent from the original roster');
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(2)::TEXT, true);
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001',
  pg_temp.run_evidence('MapWorldsStrand', '2025-11-28T19:00:30Z', '2025-11-28T19:02:30Z')) $$,
  'An existing contributor can replace their report at capacity');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(3)::TEXT, true);
SELECT lives_ok($$ SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000006', pg_temp.run_evidence()) $$,
  'A member outside the original timed roster can add matching evidence');
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(1)::TEXT, true);
SELECT is((public.start_party_run_session('29000000-0000-0000-0000-000000000001', '49000000-0000-0000-0000-000000000006',
  pg_temp.run_member(1), ARRAY[pg_temp.run_member(1), pg_temp.run_member(2)])).status, 'completed',
  'A legacy start retry still matches its original participants after a late contribution');

SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(8)::TEXT, true);
SELECT is(public.list_party_run_contributions('49000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'Contributions are private to the workspace');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence())
$$, '42501', 'Party run tracking is unavailable', 'An outsider cannot contribute to another party');

RESET ROLE;
DELETE FROM public.group_members WHERE group_id = '29000000-0000-0000-0000-000000000001' AND user_id = pg_temp.run_member(2);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(2)::TEXT, true);
SELECT is(public.list_party_run_contributions('49000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'Departed members lose access to their own report');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('49000000-0000-0000-0000-000000000001', pg_temp.run_evidence())
$$, '42501', 'Party run tracking is unavailable', 'Departed members cannot replace their report');
SELECT set_config('request.jwt.claim.sub', pg_temp.run_member(1)::TEXT, true);
SELECT is(jsonb_array_length(public.list_party_run_contributions('49000000-0000-0000-0000-000000000001')), 5,
  'The party retains historical recap evidence after someone leaves');

SELECT * FROM finish();
ROLLBACK;
