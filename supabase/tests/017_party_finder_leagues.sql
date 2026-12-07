BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(49);

INSERT INTO auth.users (id, email) VALUES
  ('17100000-0000-0000-0000-000000000001', 'private-organizer@example.invalid'),
  ('17100000-0000-0000-0000-000000000002', 'private-applicant@example.invalid'),
  ('17100000-0000-0000-0000-000000000003', 'other-league-member@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('17100000-0000-0000-0000-000000000001', 'PrivateOrganizer#1111', '17200000-0000-0000-0000-000000000001'),
  ('17100000-0000-0000-0000-000000000002', 'PrivateApplicant#2222', '17200000-0000-0000-0000-000000000002'),
  ('17100000-0000-0000-0000-000000000003', 'DifferentLeague#3333', '17200000-0000-0000-0000-000000000003');
INSERT INTO public.groups (id, name, invite_code, created_by, league) VALUES
  ('17300000-0000-0000-0000-000000000001', 'First public party', 'finder-aa', '17100000-0000-0000-0000-000000000001', 'Public League A'),
  ('17300000-0000-0000-0000-000000000002', 'Second public party', 'finder-bb', '17100000-0000-0000-0000-000000000003', 'Public League B'),
  ('17300000-0000-0000-0000-000000000003', 'Private workspace', 'finder-cc', '17100000-0000-0000-0000-000000000001', 'Private League A (PL12345)');
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('17300000-0000-0000-0000-000000000001', '17100000-0000-0000-0000-000000000001', 'admin'),
  ('17300000-0000-0000-0000-000000000001', '17100000-0000-0000-0000-000000000002', 'viewer'),
  ('17300000-0000-0000-0000-000000000002', '17100000-0000-0000-0000-000000000003', 'admin'),
  ('17300000-0000-0000-0000-000000000003', '17100000-0000-0000-0000-000000000001', 'admin');

-- Existing listing links and even a legacy singleton set to an unverified
-- league are subject to the same current classification as new listings.
INSERT INTO public.party_finder_pilot (league) VALUES ('Private League A (PL12345)');
INSERT INTO public.party_finder_listings (
  id, group_id, league, title, roles, activity, schedule, gateway, language, loot_split, expires_at
) VALUES
  ('17400000-0000-0000-0000-000000000001', '17300000-0000-0000-0000-000000000001',
    'Public League A', 'Public A listing', 'Support', 'Maps', 'Evenings', 'Frankfurt', 'English', 'Even split', now() + interval '1 day'),
  ('17400000-0000-0000-0000-000000000002', '17300000-0000-0000-0000-000000000002',
    'Public League B', 'Public B listing', 'Support', 'Maps', 'Evenings', 'Frankfurt', 'English', 'Even split', now() + interval '1 day'),
  ('17400000-0000-0000-0000-000000000003', '17300000-0000-0000-0000-000000000003',
    'Private League A (PL12345)', 'Private A listing', 'Support', 'Maps', 'Evenings', 'Frankfurt', 'English', 'Even split', now() + interval '1 day');

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Public League A', 'Public League B'], statement_timestamp());
SELECT is(public.get_party_finder_league_directory()->'public_leagues', '["Public League A","Public League B"]'::jsonb,
  'The service returns the verified public catalog without a viewer');
SELECT is(public.get_party_finder_league_directory()->>'public_fresh', 'true', 'A newly verified catalog can be reused');
SELECT is(public.get_party_finder_league_directory()->'account_leagues', '[]'::jsonb, 'A guest has no account league proofs');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT ok(NOT has_table_privilege('anon', 'public.party_finder_public_leagues', 'SELECT'), 'Guests cannot read the private catalog table');
SELECT ok(NOT has_function_privilege('anon', 'public.get_party_finder_league_directory(uuid)', 'EXECUTE'),
  'Guests cannot request a trusted account directory');
SELECT ok(NOT has_function_privilege('anon', 'public.sync_party_finder_public_leagues(text[],timestamptz)', 'EXECUTE'),
  'Guests cannot register public leagues');
SELECT is(public.get_party_finder_league(), 'Public League A', 'A private singleton is ignored by legacy previews');
SELECT is(public.list_party_finder_listings('Public League A')->0->>'id', '17400000-0000-0000-0000-000000000001',
  'Guests can browse the first public league');
SELECT is(public.list_party_finder_listings('Public League A')->0->>'is_private', 'false',
  'Verified public listings are labeled public');
SELECT is(public.list_party_finder_listings('Public League B')->0->>'id', '17400000-0000-0000-0000-000000000002',
  'Guests can browse a second public league without operator configuration');
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 2, 'The legacy board shows only verified public listings');
SELECT is(public.list_party_finder_listings('Private League A (PL12345)'), '[]'::jsonb,
  'A private league board is empty for guests');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003'), NULL::jsonb,
  'A guest cannot open a direct private listing link');
SELECT ok(NOT (public.get_party_finder_listing('17400000-0000-0000-0000-000000000001') ? 'viewer_is_party_member'),
  'Guest public detail omits viewer membership');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000001', true);
SELECT ok(NOT has_function_privilege('authenticated', 'public.sync_party_finder_account_leagues(uuid,text[],timestamptz)', 'EXECUTE'),
  'Signed-in users cannot create league access proofs');
SELECT ok(NOT has_function_privilege('authenticated', 'public.get_party_finder_league_directory(uuid)', 'EXECUTE'),
  'Signed-in users cannot query another account directory directly');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_finder_account_leagues', 'SELECT'),
  'Account league proof storage is server-only');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_finder_account_leagues', 'INSERT'),
  'Signed-in users cannot write proof rows');
SELECT is(public.my_party_finder_groups('Private League A (PL12345)'), '[]'::jsonb, 'An admin without a GGG proof cannot manage private listings');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '17300000-0000-0000-0000-000000000003', 'Private A listing', 'Support', 'Maps',
  'Evenings', 'Frankfurt', 'English', 'Even split'
) $$, '42501', 'This party cannot publish a Finder listing', 'An admin must have verified access to post in a private league');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_account_leagues(
  '17100000-0000-0000-0000-000000000001', ARRAY['Private League A (PL12345)'], statement_timestamp());
SELECT public.sync_party_finder_account_leagues(
  '17100000-0000-0000-0000-000000000002', ARRAY['Private League A (PL12345)'], statement_timestamp());
SELECT public.sync_party_finder_account_leagues(
  '17100000-0000-0000-0000-000000000003', ARRAY['Different League (PL99999)'], statement_timestamp());
SELECT is(public.get_party_finder_league_directory('17100000-0000-0000-0000-000000000002')->'account_leagues',
  '["Private League A (PL12345)"]'::jsonb, 'The service directory returns only the target account proof');
SELECT is(public.get_party_finder_league_directory('17100000-0000-0000-0000-000000000002')->>'account_fresh', 'true',
  'A newly verified proof can be reused');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000001', true);
SELECT is(public.my_party_finder_groups('Private League A (PL12345)')->0->>'is_private', 'true',
  'A verified admin can manage recruitment in the private league');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003')->'viewer_is_party_member', 'true'::jsonb,
  'Private detail identifies membership for the authorized viewer');
SELECT is(jsonb_array_length(public.my_party_finder_groups()), 1, 'The legacy organizer view only shows verified public leagues');
SELECT is(public.my_party_finder_groups('Public League A')->0->>'league', 'Public League A',
  'The organizer view follows the selected league');
SELECT is(public.publish_party_finder_listing(
  '17300000-0000-0000-0000-000000000003', 'Private A listing', 'Support', 'Maps',
  'Evenings', 'Frankfurt', 'English', 'Even split'
), '17400000-0000-0000-0000-000000000003'::uuid, 'A verified admin renews the private listing in the saved workspace league');
SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000002', true);
SELECT is(public.list_party_finder_listings('Private League A (PL12345)')->0->>'id', '17400000-0000-0000-0000-000000000003',
  'A verified player can browse the same private league');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003')->>'is_private', 'true',
  'The direct listing is private and visible to players in the league');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003')->'viewer_is_party_member', 'false'::jsonb,
  'Matching league access does not imply party membership');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000001')->'viewer_is_party_member', 'true'::jsonb,
  'A non-admin member can tell that a public listing belongs to their party');
SELECT ok(NOT (public.list_party_finder_listings('Public League A')->0 ? 'viewer_is_party_member'),
  'The shared board projection omits viewer membership');
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 2,
  'An authenticated legacy browse still excludes private listings');
SELECT lives_ok($$ SELECT public.apply_to_party_finder_listing('17400000-0000-0000-0000-000000000003', 'Private league trial') $$,
  'A verified player can apply to a private listing in the same league');
SELECT is(public.my_party_finder_applications()->0->>'league', 'Private League A (PL12345)', 'The applicant activity includes the league for filtering');
SELECT is(public.my_party_finder_applications()->0->>'is_private', 'true', 'Private application visibility is explicit');
SELECT ok(NOT public.is_group_member('17300000-0000-0000-0000-000000000003'), 'A private league application grants no workspace membership');

SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000003', true);
SELECT is(public.list_party_finder_listings('Private League A (PL12345)'), '[]'::jsonb,
  'Verification for a different league cannot disclose private listings');
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003'), NULL::jsonb,
  'Verification for a different league cannot disclose a direct listing');
SELECT throws_ok($$ SELECT public.apply_to_party_finder_listing('17400000-0000-0000-0000-000000000003', 'Different league') $$,
  '42501', 'This listing is unavailable for applications', 'A verified account in a different league cannot apply');
SELECT throws_ok($$ SELECT public.report_party_finder_listing('17400000-0000-0000-0000-000000000003', 'Different league') $$,
  '42501', 'This listing is unavailable for reporting', 'A different league cannot use reporting to check a private listing');
SELECT is(public.my_party_finder_applications(), '[]'::jsonb, 'Applications stay private to applicant and authorized organizers');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_account_leagues(
  '17100000-0000-0000-0000-000000000002', ARRAY[]::TEXT[], statement_timestamp());
SELECT public.sync_party_finder_account_leagues(
  '17100000-0000-0000-0000-000000000002', ARRAY['Private League A (PL12345)'], statement_timestamp() - interval '1 minute');
SELECT is(public.get_party_finder_league_directory('17100000-0000-0000-0000-000000000002')->'account_leagues',
  '[]'::jsonb, 'An older refresh cannot reintroduce a revoked league');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000002', true);
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000003'), NULL::jsonb, 'Revocation hides the direct listing');
SELECT is(public.my_party_finder_applications(), '[]'::jsonb, 'Revocation hides private application details from that viewer');
RESET ROLE;

UPDATE public.party_finder_account_leagues SET verified_at = statement_timestamp() - interval '6 minutes'
  WHERE user_id = '17100000-0000-0000-0000-000000000001';
UPDATE public.party_finder_public_leagues SET verified_at = statement_timestamp() - interval '31 minutes';
SET LOCAL ROLE service_role;
SELECT is(public.get_party_finder_league_directory('17100000-0000-0000-0000-000000000001')->'account_leagues',
  '[]'::jsonb, 'Expired proofs are removed from the directory view');
SELECT is(public.get_party_finder_league_directory()->'public_leagues', '[]'::jsonb, 'An expired public catalog is excluded from the directory');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '17100000-0000-0000-0000-000000000001', true);
SELECT is(public.list_party_finder_listings('Private League A (PL12345)'), '[]'::jsonb, 'Expired account verification fails closed');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_listing('17400000-0000-0000-0000-000000000001'), NULL::jsonb, 'Expired public classification fails closed');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
