BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('27100000-0000-0000-0000-000000000001', 'poe2-finder-organizer@example.invalid'),
  ('27100000-0000-0000-0000-000000000002', 'poe2-finder-applicant@example.invalid'),
  ('27100000-0000-0000-0000-000000000003', 'poe2-finder-outsider@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('27100000-0000-0000-0000-000000000001', 'Organizer#1111', '27200000-0000-0000-0000-000000000001'),
  ('27100000-0000-0000-0000-000000000002', 'Applicant#2222', '27200000-0000-0000-0000-000000000002'),
  ('27100000-0000-0000-0000-000000000003', 'Outsider#3333', '27200000-0000-0000-0000-000000000003');
SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, game, league, created_by) VALUES
  ('27300000-0000-0000-0000-000000000001', 'PoE1 party', 'dual-finder-1', 'poe1', 'Shared Name',
    '27100000-0000-0000-0000-000000000001'),
  ('27300000-0000-0000-0000-000000000002', 'PoE2 party', 'dual-finder-2', 'poe2', 'Shared Name',
    '27100000-0000-0000-0000-000000000001'),
  ('27300000-0000-0000-0000-000000000003', 'PoE2 private league', 'dual-finder-3', 'poe2', 'Private Test (PL12345)',
    '27100000-0000-0000-0000-000000000001');
INSERT INTO public.group_members (group_id, user_id, role)
SELECT id, created_by, 'admin' FROM public.groups WHERE id::text LIKE '27300000-%';

CREATE FUNCTION pg_temp.finder_details(role TEXT DEFAULT 'mapper') RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'roles', jsonb_build_array(role), 'region', 'europe', 'languages', jsonb_build_array('en'),
    'other', '', 'play_times', '[]'::jsonb, 'time_zone', 'UTC'
  );
$$;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Shared Name'], statement_timestamp());
SELECT public.sync_party_finder_account_leagues(
  '27100000-0000-0000-0000-000000000001', ARRAY['Private Test (PL12345)'], statement_timestamp()
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '27100000-0000-0000-0000-000000000001', true);
SELECT throws_ok($$ SELECT public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000002', 'PoE2 public party', pg_temp.finder_details()
) $$, '42501', 'This party cannot publish a Finder listing', 'PoE1 public catalog cannot verify PoE2 publication');
SELECT set_config('test.poe1_finder_listing', public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000001', 'PoE1 public party', pg_temp.finder_details()
)::text, true);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues('poe2', ARRAY['Shared Name', 'PoE2 Only'], statement_timestamp());
SELECT is(public.get_party_finder_league_directory('poe2', '27100000-0000-0000-0000-000000000001')->'account_leagues',
  '[]'::jsonb, 'PoE2 league directory omits the verified PoE1 private leagues');
SELECT is(public.get_party_finder_league_directory('27100000-0000-0000-0000-000000000001')->'public_leagues',
  '["Shared Name"]'::jsonb, 'The legacy league directory maintains a separate PoE1 cache');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000003', 'Private party', pg_temp.finder_details()
) $$, '42501', 'This party cannot publish a Finder listing', 'PoE1 private league access cannot verify PoE2 publication');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000002', 'Invalid roles', pg_temp.finder_details('mana_guardian')
) $$, '22023', 'Choose valid Path of Exile 2 roles', 'PoE2 publication requires roles supported by its game');
SELECT set_config('test.poe2_finder_listing', public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000002', 'PoE2 public party', pg_temp.finder_details()
)::text, true);
SELECT is(public.publish_party_finder_listing_details(
  '27300000-0000-0000-0000-000000000002', 'PoE2 renewed party', pg_temp.finder_details()
)::text, current_setting('test.poe2_finder_listing'), 'PoE2 renews the same public listing link');
SELECT is(public.my_party_finder_groups('poe2', 'Shared Name')->0->>'id',
  '27300000-0000-0000-0000-000000000002', 'Organizer sees their managed PoE2 party');
SELECT is(public.my_party_finder_groups('poe2', 'Private Test (PL12345)'), '[]'::jsonb,
  'The PoE2 recruitment form cannot select a private league party');
SELECT is(public.my_party_finder_groups('Shared Name')->0->>'id',
  '27300000-0000-0000-0000-000000000001', 'Legacy Organizer results stay on PoE1');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', true);
SET LOCAL ROLE anon;
SELECT is(jsonb_array_length(public.list_party_finder_listings('poe2', 'Shared Name')), 1,
  'PoE2 board contains only the requested game despite the identical league name');
SELECT is(public.list_party_finder_listings('poe2', 'Shared Name')->0->>'id',
  current_setting('test.poe2_finder_listing'), 'PoE2 board returns the PoE2 listing');
SELECT is(public.list_party_finder_listings('poe1', 'Shared Name')->0->>'id',
  current_setting('test.poe1_finder_listing'), 'PoE1 board returns the PoE1 listing');
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 1, 'Legacy public board does not mix in PoE2');
SELECT is(public.get_party_finder_listing(current_setting('test.poe2_finder_listing')::uuid)->>'game',
  'poe2', 'Anonymous visitors can open a PoE2 listing link by ID');
SELECT ok(NOT (public.get_party_finder_listing(current_setting('test.poe2_finder_listing')::uuid)
    ?| ARRAY['group_id', 'invite_code', 'contact_name', 'viewer_is_party_member']),
  'Anonymous PoE2 details omit private information');
SELECT ok(NOT has_function_privilege('authenticated', 'public.sync_party_finder_public_leagues(text,text[],timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.get_party_finder_league_directory(text,uuid)', 'EXECUTE'),
  'Only the server can access or refresh Finder verification');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '27100000-0000-0000-0000-000000000002', true);
SELECT lives_ok($$ SELECT public.apply_to_party_finder_listing(
  current_setting('test.poe2_finder_listing')::uuid, 'I can clear maps.'
) $$, 'A verified PoE account can apply to a public PoE2 listing');
SELECT is(public.my_party_finder_applications('poe2')->0->>'game', 'poe2', 'Applicant sees the PoE2 application');
SELECT is(public.my_party_finder_applications(), '[]'::jsonb, 'PoE2 applications never appear in legacy results');
SELECT set_config('request.jwt.claim.sub', '27100000-0000-0000-0000-000000000001', true);
SELECT lives_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications('poe2')->0->>'id')::uuid, 'accepted'
) $$, 'Organizer can accept a PoE2 applicant');
SELECT set_config('request.jwt.claim.sub', '27100000-0000-0000-0000-000000000003', true);
SELECT is(public.my_party_finder_applications('poe2'), '[]'::jsonb, 'Unrelated accounts cannot read PoE2 applications');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT is(public.party_finder_discord_status(
  current_setting('test.poe2_finder_listing')::uuid, '27100000-0000-0000-0000-000000000001'
), 'unavailable', 'Discord automation remains unavailable for PoE2');
RESET ROLE;

UPDATE public.groups SET game = 'poe1' WHERE id = '27300000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(public.get_party_finder_listing(current_setting('test.poe2_finder_listing')::uuid), NULL::jsonb,
  'A listing cannot follow its workspace into a different game with the same league name');
SELECT throws_ok($$ SELECT public.apply_to_party_finder_listing(
  current_setting('test.poe2_finder_listing')::uuid, 'I can clear maps.'
) $$, '42501', 'This listing is unavailable for applications', 'A mismatched workspace game blocks applications');
RESET ROLE;
UPDATE public.groups SET game = 'poe2' WHERE id = '27300000-0000-0000-0000-000000000002';

UPDATE public.party_finder_public_leagues
SET verified_at = statement_timestamp() - INTERVAL '31 minutes' WHERE game = 'poe2';
SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_listing(current_setting('test.poe2_finder_listing')::uuid), NULL::jsonb,
  'Expired PoE2 league verification removes PoE2 listings from public view');
SELECT is(public.list_party_finder_listings('poe1', 'Shared Name')->0->>'id',
  current_setting('test.poe1_finder_listing'), 'PoE2 cache expiration does not remove PoE1 listings');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
