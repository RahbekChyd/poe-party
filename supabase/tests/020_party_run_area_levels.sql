BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

CREATE FUNCTION pg_temp.area_level_evidence(p_level JSONB DEFAULT NULL, p_map_fields JSONB DEFAULT '{}'::JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('version', 1, 'source', 'client_log', 'maps', jsonb_build_array(
    jsonb_build_object('area', 'MapWorldsStrand', 'visits', jsonb_build_array(
      jsonb_build_object('started_at', '2025-11-28T19:00:00Z', 'ended_at', '2025-11-28T19:02:00Z')
    )) || CASE WHEN p_level IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('area_level', p_level) END
      || p_map_fields
  ));
$$;

INSERT INTO auth.users (id, email) VALUES
  ('1a000000-0000-0000-0000-000000000001', 'level-admin@example.invalid'),
  ('1a000000-0000-0000-0000-000000000002', 'level-viewer@example.invalid'),
  ('1a000000-0000-0000-0000-000000000003', 'level-outsider@example.invalid');
INSERT INTO public.users (id, poe_account_name) VALUES
  ('1a000000-0000-0000-0000-000000000001', 'LevelAdmin#0001'),
  ('1a000000-0000-0000-0000-000000000002', 'LevelViewer#0002'),
  ('1a000000-0000-0000-0000-000000000003', 'LevelOutsider#0003');
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('2a000000-0000-0000-0000-000000000001', 'Area level test party', 'arealvl1',
    '1a000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test', false);
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('2a000000-0000-0000-0000-000000000001', '1a000000-0000-0000-0000-000000000001', 'admin'),
  ('2a000000-0000-0000-0000-000000000001', '1a000000-0000-0000-0000-000000000002', 'viewer');

INSERT INTO public.party_run_sessions (
  id, group_id, game, league, recorder_id, participant_ids,
  started_at, finished_at, status
) VALUES (
  '4a000000-0000-0000-0000-000000000001', '2a000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  '1a000000-0000-0000-0000-000000000001', ARRAY['1a000000-0000-0000-0000-000000000001']::UUID[],
  '2025-11-28T18:59:00Z', '2025-11-28T19:10:00Z', 'review'
);

SELECT ok(NOT has_function_privilege('anon', 'public.validate_party_run_review(jsonb,timestamptz,timestamptz)', 'EXECUTE'),
  'Anonymous clients cannot execute the recap validator');
SELECT ok(NOT has_function_privilege('authenticated', 'public.validate_party_run_review(jsonb,timestamptz,timestamptz)', 'EXECUTE'),
  'Signed-in clients cannot execute the recap validator directly');
SELECT ok(NOT has_function_privilege('anon', 'public.merge_compatible_party_run_log_levels(jsonb,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.merge_compatible_party_run_log_levels(jsonb,jsonb)', 'EXECUTE'),
  'The evidence merge helper is private');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_sessions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.party_run_contributions', 'SELECT'),
  'Normalized data remains private to scoped reads');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '1a000000-0000-0000-0000-000000000001', true);

SELECT lives_ok($$ SELECT public.save_party_run_review('4a000000-0000-0000-0000-000000000001', pg_temp.area_level_evidence('100')) $$,
  'The assigned recorder can save a timed recap with an area level');
SELECT is((public.save_party_run_review('4a000000-0000-0000-0000-000000000001', pg_temp.area_level_evidence())).review_summary,
  pg_temp.area_level_evidence('100'), 'An older timed client retry preserves the saved level');
SELECT throws_ok($$ SELECT public.save_party_run_review('4a000000-0000-0000-0000-000000000001',
  '{"version":1,"source":"client_log","maps":[83]}') $$, '55000', 'This party run is not awaiting review',
  'Malformed completed retries cannot replace a saved recap');

SELECT is((public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000002',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence())).review_summary,
  pg_temp.area_level_evidence(), 'Upload-first recaps still accept legacy evidence without a level');

SELECT set_config('request.jwt.claim.sub', '1a000000-0000-0000-0000-000000000002', true);
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000002', pg_temp.area_level_evidence('80')) $$,
  'A known teammate level may match a legacy recap without a level');
SELECT set_config('request.jwt.claim.sub', '1a000000-0000-0000-0000-000000000001', true);

SELECT is((public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000003',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence('83'))).id,
  '4a000000-0000-0000-0000-000000000002'::UUID, 'Reimport with a newly known level reuses the saved recap');
SELECT is((SELECT review_summary FROM public.list_party_run_sessions('2a000000-0000-0000-0000-000000000001')
  WHERE id = '4a000000-0000-0000-0000-000000000002'), pg_temp.area_level_evidence('83'), 'The original recap retains its new area level');
SELECT is((public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000002',
  '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence())).review_summary,
  pg_temp.area_level_evidence('83'), 'An old import retry preserves a known area level');
SELECT throws_ok($$
  SELECT public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000002',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence('80'))
$$, '22023', 'This session ID has already been used', 'A conflicting level cannot overwrite saved evidence');

SELECT throws_ok(format($import$
  SELECT public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000004',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence(%L))
$import$, invalid.level::TEXT), '22023', 'Map area level must be a whole number between 1 and 100', invalid.description)
FROM (VALUES
  ('0'::JSONB, 'A level of zero is rejected'),
  ('101'::JSONB, 'A level above one hundred is rejected'),
  ('83.5'::JSONB, 'Fractional area levels are rejected'),
  ('"83"'::JSONB, 'Area levels must be numbers rather than strings'),
  ('null'::JSONB, 'Unknown levels must be omitted rather than null'),
  ('true'::JSONB, 'Boolean area levels are rejected'),
  ('{"chat":"private text"}'::JSONB, 'Objects cannot carry private text in a level')
) AS invalid(level, description);

SELECT throws_ok($$
  SELECT public.import_party_run_session('2a000000-0000-0000-0000-000000000001', '4a000000-0000-0000-0000-000000000004',
    '2025-11-28T19:00:00Z', '2025-11-28T19:10:00Z', pg_temp.area_level_evidence('83', '{"raw_log":"private text"}'))
$$, '22023', 'Invalid map evidence', 'A map level does not permit raw log fields');

SELECT set_config('request.jwt.claim.sub', '1a000000-0000-0000-0000-000000000002', true);
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000002', pg_temp.area_level_evidence('80')) $$,
  'An unchanged retry still succeeds when a newly known recorder level rules out the overlap');
SELECT throws_ok($$
  SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000002', pg_temp.area_level_evidence('82'))
$$, '22023', 'No overlapping visits to the same map area were found', 'Overlapping observations with conflicting known levels do not match');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000001', pg_temp.area_level_evidence()) $$,
  'A contribution without a level still matches recorded evidence with a level');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000002', pg_temp.area_level_evidence('83')) $$,
  'A teammate can add their newly known level');
SELECT lives_ok($$ SELECT public.save_party_run_contribution('4a000000-0000-0000-0000-000000000002', pg_temp.area_level_evidence()) $$,
  'An old teammate client can retry after enrichment');
SELECT is(public.list_party_run_contributions('4a000000-0000-0000-0000-000000000002')->0->'summary',
  pg_temp.area_level_evidence('83'), 'A retry preserves the level in the private contribution');

SELECT set_config('request.jwt.claim.sub', '1a000000-0000-0000-0000-000000000003', true);
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('2a000000-0000-0000-0000-000000000001')),
  0::BIGINT, 'An outsider cannot read recaps with levels');
SELECT is(public.list_party_run_contributions('4a000000-0000-0000-0000-000000000002'),
  '[]'::JSONB, 'An outsider cannot read contributions with levels');

SELECT * FROM finish();
ROLLBACK;
