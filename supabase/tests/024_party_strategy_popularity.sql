BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

CREATE FUNCTION pg_temp.version_user(n INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('7a000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;
CREATE FUNCTION pg_temp.version_group(n INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('7b000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;
CREATE FUNCTION pg_temp.version_run(n INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('7c000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;
CREATE FUNCTION pg_temp.version_strategy(n INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
  SELECT ('7d000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;

INSERT INTO auth.users (id, email)
SELECT pg_temp.version_user(n), 'version-' || n || '@example.invalid' FROM generate_series(1, 8) n;
INSERT INTO public.users (id, poe_account_name)
SELECT pg_temp.version_user(n), 'VersionTest#' || n FROM generate_series(1, 8) n;
INSERT INTO public.groups (id, name, invite_code, game, league, created_by)
SELECT pg_temp.version_group(n), 'Version Group ' || n, 'version-test-' || n, 'poe1',
  CASE n WHEN 5 THEN 'Private Version League' WHEN 6 THEN 'Other Public League' ELSE 'Public Version League' END,
  pg_temp.version_user(n)
FROM generate_series(1, 6) n;
INSERT INTO public.group_members (group_id, user_id, role)
SELECT pg_temp.version_group(n), pg_temp.version_user(n), 'admin' FROM generate_series(1, 6) n;
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  (pg_temp.version_group(1), pg_temp.version_user(7), 'viewer'),
  (pg_temp.version_group(2), pg_temp.version_user(7), 'viewer');
INSERT INTO public.party_finder_public_leagues (singleton, leagues, verified_at)
VALUES (true, ARRAY['Public Version League', 'Other Public League'], clock_timestamp())
ON CONFLICT (singleton) DO UPDATE SET leagues = excluded.leagues, verified_at = excluded.verified_at;
INSERT INTO public.strategies (id, group_id, name, description, visibility, created_by) VALUES
  (pg_temp.version_strategy(1), pg_temp.version_group(1), 'Shared Strongboxes', 'Original setup notes', 'public', pg_temp.version_user(1)),
  (pg_temp.version_strategy(2), pg_temp.version_group(1), 'Private setup', NULL, 'group_only', pg_temp.version_user(1)),
  (pg_temp.version_strategy(3), pg_temp.version_group(5), 'Private-league setup', NULL, 'public', pg_temp.version_user(5));

CREATE TEMP TABLE setup_fixture_versions (version INTEGER PRIMARY KEY, id UUID NOT NULL);
GRANT SELECT, INSERT ON setup_fixture_versions TO authenticated;
GRANT SELECT ON setup_fixture_versions TO anon;

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_strategy_setup_versions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.party_run_shared_setups', 'INSERT')
  AND NOT has_function_privilege('anon', 'public.get_party_run_shared_setup(uuid)', 'EXECUTE'),
  'Raw setup links and stored content have no browser table privileges');
SELECT ok(NOT has_function_privilege('authenticated', 'public.set_party_strategy_popularity_league(text,boolean)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.set_party_strategy_popularity_league(text,boolean)', 'EXECUTE'),
  'Only the operator can enable public popularity');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(7)::text, true);
SELECT throws_ok($$ SELECT public.publish_party_strategy_setup_version(pg_temp.version_strategy(1)) $$,
  '42501', 'Shared strategy setup is unavailable', 'A strategy viewer cannot publish a version');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(1)::text, true);
SELECT throws_ok($$ SELECT public.publish_party_strategy_setup_version(pg_temp.version_strategy(2)) $$,
  '22023', 'Publish an original strategy in a verified public PoE1 league first', 'A private strategy cannot expose a version');
INSERT INTO setup_fixture_versions VALUES (1, public.publish_party_strategy_setup_version(pg_temp.version_strategy(1)));
SELECT is(public.publish_party_strategy_setup_version(pg_temp.version_strategy(1)),
  (SELECT id FROM setup_fixture_versions WHERE version = 1), 'Publishing the same setup twice is idempotent');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(5)::text, true);
SELECT throws_ok($$ SELECT public.publish_party_strategy_setup_version(pg_temp.version_strategy(3)) $$,
  '22023', 'Publish an original strategy in a verified public PoE1 league first', 'Private-league setups are unavailable');

RESET ROLE;
UPDATE public.strategies SET description = 'Updated setup notes' WHERE id = pg_temp.version_strategy(1);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(1)::text, true);
INSERT INTO setup_fixture_versions VALUES (2, public.publish_party_strategy_setup_version(pg_temp.version_strategy(1)));
SELECT is(jsonb_array_length(public.list_party_strategy_setup_versions(pg_temp.version_strategy(1))), 2,
  'An explicitly published edit receives its own version');
RESET ROLE;
SELECT is((SELECT setup->>'description' FROM public.party_strategy_setup_versions WHERE strategy_id = pg_temp.version_strategy(1) AND version = 1),
  'Original setup notes', 'Later edits leave the published snapshot intact');

INSERT INTO public.party_run_sessions (
  id, group_id, game, league, recorder_id, participant_ids, status, started_at, finished_at, reviewed_at, review_summary
)
SELECT pg_temp.version_run(n), g.id, g.game, g.league, g.created_by, ARRAY[g.created_by], 'completed',
  CASE WHEN n = 8 THEN now() - interval '1 day' ELSE now() + interval '1 hour' END,
  CASE WHEN n = 8 THEN now() - interval '23 hours' ELSE now() + interval '2 hours' END,
  CASE WHEN n = 8 THEN now() - interval '22 hours' ELSE now() + interval '3 hours' END,
  '{"version":1,"source":"client_log","maps":[]}'::jsonb
FROM generate_series(2, 8) n
JOIN public.groups g ON g.id = pg_temp.version_group(CASE WHEN n >= 7 THEN 2 ELSE n END);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(8)::text, true);
SELECT is(public.get_party_run_shared_setup(pg_temp.version_run(2)), NULL::jsonb, 'Outsider cannot read a workspace setup link');
SELECT throws_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(2), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, '42501', 'Party run tracking is unavailable', 'Outsider cannot link a setup to a recap');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(7)::text, true);
SELECT throws_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(2), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, '42501', 'Only a workspace admin can share run setup use', 'Viewer cannot consent to share usage');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(6)::text, true);
SELECT throws_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(6), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, '22023', 'Choose a public setup version from this league published before the run', 'A public league cannot claim another league version');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(2)::text, true);
SELECT is(jsonb_array_length(public.list_party_run_setup_versions(pg_temp.version_run(2), 'strongBOX')), 2,
  'Organizer can search eligible setup versions for this run');
SELECT throws_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(8), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, '22023', 'Choose a public setup version from this league published before the run', 'Run cannot assert use of a version published later');
SELECT lives_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(2), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, 'Admin can explicitly link an eligible version');
SELECT throws_ok($$
  SELECT public.set_party_run_shared_setup(pg_temp.version_run(7), (SELECT id FROM setup_fixture_versions WHERE version = 1))
$$, '55000', 'An overlapping recap already shares a setup version', 'Overlapping recaps do not inflate usage');
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(3)::text, true);
SELECT public.set_party_run_shared_setup(pg_temp.version_run(3), (SELECT id FROM setup_fixture_versions WHERE version = 1));

SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1)), '[]'::jsonb, 'Publication is off by default');
SELECT is(jsonb_array_length(public.list_public_party_strategy_setup_versions(pg_temp.version_strategy(1))), 2,
  'Explicitly published versions are available before popularity is enabled');
SELECT is(public.get_public_party_strategy_setup_version((SELECT id FROM setup_fixture_versions WHERE version = 1))->>'description',
  'Original setup notes', 'A public reader can inspect the frozen version before playing it');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT throws_ok($$ SELECT public.set_party_strategy_popularity_league('Private Version League', true) $$,
  '22023', 'Choose a verified public PoE1 league', 'The operator cannot publish an unverified league');
SELECT public.set_party_strategy_popularity_league('Public Version League', true);
SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1)), '[]'::jsonb,
  'A version with fewer than three participating workspaces is withheld');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.version_user(4)::text, true);
SELECT public.set_party_run_shared_setup(pg_temp.version_run(4), (SELECT id FROM setup_fixture_versions WHERE version = 1));
SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1))->0->>'parties', '3', 'The public result counts distinct parties');
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1))->0->>'runs', '3', 'Only explicitly linked runs count');
SELECT is((public.get_party_strategy_popularity(pg_temp.version_strategy(1))->0) - ARRAY['version','published_at','parties','runs'],
  '{}'::jsonb, 'The public projection contains no workspace IDs, participants, recaps, or setup values');
SET LOCAL ROLE authenticated;
SELECT public.set_party_run_shared_setup(pg_temp.version_run(4), NULL);
SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1)), '[]'::jsonb, 'Withdrawal removes the result immediately');

SET LOCAL ROLE authenticated;
SELECT public.set_party_run_shared_setup(pg_temp.version_run(4), (SELECT id FROM setup_fixture_versions WHERE version = 1));
RESET ROLE;
UPDATE public.strategies SET visibility = 'group_only' WHERE id = pg_temp.version_strategy(1);
SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1)), '[]'::jsonb,
  'Unpublishing the underlying strategy removes version popularity');
SELECT is(public.get_public_party_strategy_setup_version((SELECT id FROM setup_fixture_versions WHERE version = 1)),
  NULL::jsonb, 'Unpublishing also withdraws the frozen setup itself');
RESET ROLE;
UPDATE public.strategies SET visibility = 'public' WHERE id = pg_temp.version_strategy(1);
SET LOCAL ROLE anon;
SELECT is(public.get_party_strategy_popularity(pg_temp.version_strategy(1)), '[]'::jsonb,
  'Republishing the strategy does not restore withdrawn versions');

SELECT * FROM finish();
ROLLBACK;
