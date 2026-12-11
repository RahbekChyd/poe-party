BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('16000000-0000-0000-0000-000000000001', 'run-admin@example.invalid'),
  ('16000000-0000-0000-0000-000000000002', 'run-recorder@example.invalid'),
  ('16000000-0000-0000-0000-000000000003', 'run-observer@example.invalid'),
  ('16000000-0000-0000-0000-000000000004', 'run-outsider@example.invalid');

INSERT INTO public.users (id, poe_account_name) VALUES
  ('16000000-0000-0000-0000-000000000001', 'RunAdmin#0001'),
  ('16000000-0000-0000-0000-000000000002', 'RunRecorder#0002'),
  ('16000000-0000-0000-0000-000000000003', 'RunObserver#0003'),
  ('16000000-0000-0000-0000-000000000004', 'RunOutsider#0004');

SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('26000000-0000-0000-0000-000000000001', 'Mapping party', 'run00001', '16000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test', false),
  ('26000000-0000-0000-0000-000000000002', 'One-member party', 'run00002', '16000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test', false),
  ('26000000-0000-0000-0000-000000000003', 'Legacy solo workspace', 'run00003', '16000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test', true),
  ('26000000-0000-0000-0000-000000000004', 'PoE 2 group', 'run00004', '16000000-0000-0000-0000-000000000001', 'poe2', 'Trade Test', false),
  ('26000000-0000-0000-0000-000000000005', 'Outsider group', 'run00005', '16000000-0000-0000-0000-000000000004', 'poe1', 'Trade Test', false);

INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 'admin'),
  ('26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002', 'viewer'),
  ('26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', 'viewer'),
  ('26000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000001', 'admin'),
  ('26000000-0000-0000-0000-000000000003', '16000000-0000-0000-0000-000000000001', 'admin'),
  ('26000000-0000-0000-0000-000000000004', '16000000-0000-0000-0000-000000000001', 'admin'),
  ('26000000-0000-0000-0000-000000000005', '16000000-0000-0000-0000-000000000004', 'admin');

INSERT INTO public.strategies (id, group_id, name, created_by, atlas_tree_url, setup_cutoff_at) VALUES
  ('36000000-0000-0000-0000-000000000001', '26000000-0000-0000-0000-000000000001', 'Original setup',
    '16000000-0000-0000-0000-000000000001', 'https://www.pathofexile.com/atlas-skill-tree/original', '2026-01-01');
UPDATE public.groups SET current_strategy_id = '36000000-0000-0000-0000-000000000001'
WHERE id = '26000000-0000-0000-0000-000000000001';

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_sessions', 'SELECT'), 'Members must use the scoped read RPC');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_run_sessions', 'UPDATE'), 'Members cannot alter persisted evidence directly');
SELECT ok(NOT has_function_privilege('anon', 'public.list_party_run_sessions(uuid)', 'EXECUTE'), 'There is no anonymous session read');
SELECT ok(NOT has_function_privilege('authenticated', 'public.lock_party_run_session(uuid)', 'EXECUTE'), 'Clients cannot invoke the internal row locker');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

SELECT ok(public.party_run_pilot_enabled('26000000-0000-0000-0000-000000000001'), 'The preview RPC allows a viewer to access private PoE1 session history');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
    '16000000-0000-0000-0000-000000000003', ARRAY['16000000-0000-0000-0000-000000000003', '16000000-0000-0000-0000-000000000001']::uuid[])
$$, '42501', 'Party run tracking is unavailable', 'A viewer cannot start a run');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000001', true);
SELECT ok(public.party_run_pilot_enabled('26000000-0000-0000-0000-000000000002'), 'The preview RPC works for a one-member party');
SELECT ok(public.party_run_pilot_enabled('26000000-0000-0000-0000-000000000003'), 'The preview RPC works for a legacy solo workspace');
SELECT ok(NOT public.party_run_pilot_enabled('26000000-0000-0000-0000-000000000004'), 'Log-based pilot features require PoE1');
SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000004', '46000000-0000-0000-0000-000000000005',
  '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001']::uuid[])).game,
  'poe2', 'A PoE2 admin can start a timed run');
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000005')).status,
  'review', 'A PoE2 timed run can be finished');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000005', '{"version":1,"source":"client_log","maps":[]}')
$$, '22023', 'PoE2 party runs require a manual recap', 'A PoE2 recorder cannot submit a client log as a timed review');
SELECT throws_ok($$
  SELECT public.import_party_run_session('26000000-0000-0000-0000-000000000004', '46000000-0000-0000-0000-000000000006',
    '2026-11-07 10:00:00Z', '2026-11-07 12:00:00Z', '{"version":1,"source":"client_log","maps":[]}')
$$, '42501', 'Party run tracking is unavailable', 'PoE2 direct imports remain gated');
SELECT is((public.save_party_run_review('46000000-0000-0000-0000-000000000005',
  '{"version":1,"source":"manual","reported_map_count":4,"reported_minutes":18}')).status,
  'completed', 'A PoE2 recorder can save a manual recap');
SELECT is(public.get_party_run_session('46000000-0000-0000-0000-000000000005')->'review_summary'->>'source',
  'manual', 'The PoE2 detail RPC returns the manual recap to current members');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000004')),
  1::bigint, 'The PoE2 history RPC includes the completed run');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')),
  0::bigint, 'Same-named leagues do not share run history across games');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000004',
    '16000000-0000-0000-0000-000000000001', ARRAY[]::uuid[])
$$, '22023', 'Choose one to six party members and a recorder', 'A run requires at least one participant');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000004',
    '16000000-0000-0000-0000-000000000001', array_fill('16000000-0000-0000-0000-000000000001'::uuid, ARRAY[7]))
$$, '22023', 'Choose one to six party members and a recorder', 'A run cannot exceed six participants');
SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000003', '46000000-0000-0000-0000-000000000004',
  '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001']::uuid[])).status,
  'active', 'A founder can start recording in a legacy one-member workspace');
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000004')).status,
  'review', 'A founder can finish a one-person run');
SELECT is((public.save_party_run_review('46000000-0000-0000-0000-000000000004',
  '{"version":1,"source":"manual","reported_map_count":3,"reported_minutes":15}')).status,
  'completed', 'A founder can save their recap');
SELECT is((SELECT participant_ids FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000003')),
  ARRAY['16000000-0000-0000-0000-000000000001']::uuid[], 'The saved recap retains its single participant');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
    '16000000-0000-0000-0000-000000000004', ARRAY['16000000-0000-0000-0000-000000000004', '16000000-0000-0000-0000-000000000001']::uuid[])
$$, '22023', 'Participants must be current group members', 'An organizer cannot name an outsider as recorder');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
    '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001']::uuid[])
$$, '22023', 'Choose distinct participants and a recorder from the party', 'Participants must be distinct');

SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
  '16000000-0000-0000-0000-000000000002', ARRAY['16000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000001']::uuid[])).status,
  'active', 'An admin can delegate recording to a participating viewer');
SELECT is((SELECT league FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')),
  'Trade Test', 'Session context inherits the workspace league');
SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
  '16000000-0000-0000-0000-000000000002', ARRAY['16000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002']::uuid[])).started_at,
  (SELECT started_at FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 'Reordering participants in a start retry reuses the same session');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001',
    '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002']::uuid[])
$$, '22023', 'This session ID has already been used', 'A replay cannot change the recorder');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000002',
    '16000000-0000-0000-0000-000000000002', ARRAY['16000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000001']::uuid[])
$$, '55000', 'Finish or discard the current party run first', 'Two active sessions cannot overlap');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000004', true);
SELECT ok(NOT public.party_run_pilot_enabled('26000000-0000-0000-0000-000000000001'), 'The preview RPC denies access to an outsider');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 0::bigint, 'An outsider cannot see sessions');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000003')), 0::bigint, 'An outsider cannot see a completed one-person recap');
SELECT is(public.get_party_run_session('46000000-0000-0000-0000-000000000005'), NULL::jsonb,
  'An outsider cannot see a known PoE2 run');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000004')),
  0::bigint, 'An outsider cannot see PoE2 session history');
SELECT throws_ok($$ SELECT public.finish_party_run_session('46000000-0000-0000-0000-000000000001') $$,
  '42501', 'Party run tracking is unavailable', 'An outsider cannot finish a known session ID');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000003', true);
SELECT throws_ok($$ SELECT public.finish_party_run_session('46000000-0000-0000-0000-000000000001') $$,
  '42501', 'Only the recorder or a workspace editor can finish this run', 'An unassigned viewer cannot finish a run');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000001', true);
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000001')).status,
  'review', 'An organizer can freeze the end time with a delegated recorder');
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000001')).finished_at,
  (SELECT finished_at FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 'A finish retry preserves the server end time');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000001', '{"version":1,"source":"manual","reported_map_count":5,"reported_minutes":15}')
$$, '42501', 'Only the assigned recorder can save this review', 'Even the admin cannot submit the recorder review');

RESET ROLE;
UPDATE public.strategies SET name = 'Changed setup', atlas_tree_url = 'https://www.pathofexile.com/atlas-skill-tree/changed'
WHERE id = '36000000-0000-0000-0000-000000000001';
-- Fixed valid anchors make nested range tests deterministic.
UPDATE public.party_run_sessions SET started_at = '2026-11-07 10:00:00Z', finished_at = '2026-11-07 12:00:00Z'
WHERE id = '46000000-0000-0000-0000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000002', true);
SELECT is((SELECT strategy_context->>'atlas_tree_url' FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')),
  'https://www.pathofexile.com/atlas-skill-tree/original', 'Strategy edits cannot retroactively replace the session Atlas');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000001',
    '{"version":1,"source":"client_log","maps":[{"area":"First map","visits":[{"started_at":"2026-11-07T09:00:00Z","ended_at":"2026-11-07T10:01:00Z"}]}]}')
$$, '22023', 'Map visits must fit within the session', 'Evidence cannot precede the session');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000001',
    '{"version":1,"source":"client_log","maps":[{"area":"First map","visits":[{"started_at":"2026-11-07T10:00:00Z","ended_at":"2026-11-07T10:05:00Z"}]},{"area":"Second map","visits":[{"started_at":"2026-11-07T10:04:00Z","ended_at":"2026-11-07T10:06:00Z"}]}]}')
$$, '22023', 'Map visits must not overlap', 'A tracker cannot occupy two areas at once');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000001',
    '{"version":1,"source":"client_log","maps":[],"raw_log":"This should never be stored"}')
$$, '22023', 'Invalid party run evidence', 'Unrecognized fields such as raw logs cannot be persisted');
SELECT is((public.save_party_run_review('46000000-0000-0000-0000-000000000001',
  '{"version":1,"source":"client_log","maps":[{"area":"One map","visits":[{"started_at":"2026-11-07T10:00:00Z","ended_at":"2026-11-07T10:05:00Z"},{"started_at":"2026-11-07T10:06:00Z","ended_at":"2026-11-07T10:07:00Z"}]}]}')).status,
  'completed', 'The recorder can save one map with multiple visits');
SELECT is((public.save_party_run_review('46000000-0000-0000-0000-000000000001',
  '{"version":1,"source":"client_log","maps":[{"area":"One map","visits":[{"started_at":"2026-11-07T10:00:00Z","ended_at":"2026-11-07T10:05:00Z"},{"started_at":"2026-11-07T10:06:00Z","ended_at":"2026-11-07T10:07:00Z"}]}]}')).reviewed_at,
  (SELECT reviewed_at FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 'Saving the same evidence again preserves the original review');
SELECT throws_ok($$
  SELECT public.save_party_run_review('46000000-0000-0000-0000-000000000001', '{"version":1,"source":"manual","reported_map_count":5,"reported_minutes":15}')
$$, '55000', 'This party run is not awaiting review', 'Evidence cannot silently change after saving');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000001', true);
SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000002',
  '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000001']::uuid[])).status,
  'active', 'A saved review releases the open session slot');
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000002')).status, 'review', 'The recorder can finish their own run');
SELECT is((public.save_party_run_review('46000000-0000-0000-0000-000000000002',
  '{"version":1,"source":"manual","reported_map_count":3,"reported_minutes":12.5}')).review_summary->>'source',
  'manual', 'Self-reported numbers retain their provenance');

SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000003',
  '16000000-0000-0000-0000-000000000002', ARRAY['16000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000001']::uuid[])).status,
  'active', 'An organizer can start a new run');
SELECT is((public.discard_party_run_session('46000000-0000-0000-0000-000000000003')).status, 'discarded', 'An organizer can clear an abandoned run');
SELECT is((public.discard_party_run_session('46000000-0000-0000-0000-000000000003')).status, 'discarded', 'Discard is safe to retry');
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 2::bigint, 'Discarded sessions are omitted from history');

RESET ROLE;
DELETE FROM public.group_members WHERE group_id = '26000000-0000-0000-0000-000000000001'
  AND user_id = '16000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000002', true);
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')), 0::bigint, 'A departed recorder loses access to history');

SELECT set_config('request.jwt.claim.sub', '16000000-0000-0000-0000-000000000001', true);
SELECT is((public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000006',
  '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001']::uuid[])).status,
  'active', 'An organizer can start another PoE1 run before changing workspace game');
RESET ROLE;
SELECT throws_ok($$
  UPDATE public.groups SET game = 'poe2' WHERE id = '26000000-0000-0000-0000-000000000001'
$$, '55000', 'Save or discard the current party run before changing games', 'A workspace with an active run cannot change games');

SET LOCAL ROLE authenticated;
SELECT is((public.finish_party_run_session('46000000-0000-0000-0000-000000000006')).status,
  'review', 'A blocked workspace game change leaves the run operable');
RESET ROLE;
SELECT throws_ok($$
  UPDATE public.groups SET game = 'poe2' WHERE id = '26000000-0000-0000-0000-000000000001'
$$, '55000', 'Save or discard the current party run before changing games', 'A workspace with a recap pending cannot change games');
SELECT lives_ok($$
  UPDATE public.groups SET league = 'Next League' WHERE id = '26000000-0000-0000-0000-000000000001'
$$, 'An unfinished run does not block a same-game league change');

SET LOCAL ROLE authenticated;
SELECT is(public.get_party_run_session('46000000-0000-0000-0000-000000000001')->>'league',
  'Trade Test', 'Same-game history retains the league recorded on each run');
SELECT is((public.discard_party_run_session('46000000-0000-0000-0000-000000000006')).status,
  'discarded', 'An organizer can discard the open run before changing the workspace game');
RESET ROLE;
SELECT lives_ok($$
  UPDATE public.groups SET game = 'poe2' WHERE id = '26000000-0000-0000-0000-000000000001'
$$, 'A workspace can change games once all runs are closed');

SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.list_party_run_sessions('26000000-0000-0000-0000-000000000001')),
  0::bigint, 'Prior-game runs are hidden from workspace history after a game change');
SELECT is(public.get_party_run_session('46000000-0000-0000-0000-000000000001'), NULL::jsonb,
  'A known PoE1 log recap ID is hidden after changing the workspace to PoE2');
SELECT throws_ok($$ SELECT public.finish_party_run_session('46000000-0000-0000-0000-000000000001') $$,
  '42501', 'Party run tracking is unavailable', 'A finish retry cannot return a prior-game log recap');
SELECT throws_ok($$
  SELECT public.start_party_run_session('26000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000002',
    '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002']::uuid[])
$$, '22023', 'This session ID has already been used', 'A start retry cannot return a prior-game recap');

RESET ROLE;
-- Reproduce the state left behind when an older release changed games during an open run.
INSERT INTO public.party_run_sessions (id, group_id, game, league, recorder_id, participant_ids, started_at, status)
VALUES ('46000000-0000-0000-0000-000000000007', '26000000-0000-0000-0000-000000000001', 'poe1', 'Trade Test',
  '16000000-0000-0000-0000-000000000001', ARRAY['16000000-0000-0000-0000-000000000001']::uuid[], now(), 'active');
SELECT lives_ok($$
  UPDATE public.groups SET game = 'poe1' WHERE id = '26000000-0000-0000-0000-000000000001'
$$, 'A workspace can restore the recorded game for a legacy detached run');
SET LOCAL ROLE authenticated;
SELECT is((public.discard_party_run_session('46000000-0000-0000-0000-000000000007')).status,
  'discarded', 'An organizer can discard the detached run after restoring its game');

SELECT * FROM finish();
ROLLBACK;
