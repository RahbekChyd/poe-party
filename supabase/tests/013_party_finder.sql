BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(50);

INSERT INTO auth.users (id, email) VALUES
  ('13100000-0000-0000-0000-000000000001', 'finder-organizer@example.invalid'),
  ('13100000-0000-0000-0000-000000000002', 'finder-applicant@example.invalid'),
  ('13100000-0000-0000-0000-000000000003', 'finder-unrelated@example.invalid'),
  ('13100000-0000-0000-0000-000000000004', 'finder-unverified@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('13100000-0000-0000-0000-000000000001', 'Organizer#1111', '13200000-0000-0000-0000-000000000001'),
  ('13100000-0000-0000-0000-000000000002', 'Applicant#2222', '13200000-0000-0000-0000-000000000002'),
  ('13100000-0000-0000-0000-000000000003', 'Unrelated#3333', '13200000-0000-0000-0000-000000000003'),
  ('13100000-0000-0000-0000-000000000004', 'Unverified#4444', NULL);
INSERT INTO public.groups (id, name, invite_code, created_by, league, is_solo) VALUES
  ('13300000-0000-0000-0000-000000000001', 'Private workspace', 'finder11', '13100000-0000-0000-0000-000000000001', 'Recruitment League', false),
  ('13300000-0000-0000-0000-000000000002', 'Wrong league', 'finder22', '13100000-0000-0000-0000-000000000001', 'Standard', false),
  ('13300000-0000-0000-0000-000000000003', 'Founder-only workspace', 'finder33', '13100000-0000-0000-0000-000000000003', 'Recruitment League', true),
  ('13300000-0000-0000-0000-000000000004', 'Unverified admin workspace', 'finder44', '13100000-0000-0000-0000-000000000004', 'Recruitment League', false);
SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, created_by, game, league) VALUES
  ('13300000-0000-0000-0000-000000000005', 'PoE2 workspace', 'finder55', '13100000-0000-0000-0000-000000000001', 'poe2', 'Recruitment League');
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('13300000-0000-0000-0000-000000000001', '13100000-0000-0000-0000-000000000001', 'admin'),
  ('13300000-0000-0000-0000-000000000002', '13100000-0000-0000-0000-000000000001', 'admin'),
  ('13300000-0000-0000-0000-000000000003', '13100000-0000-0000-0000-000000000003', 'admin'),
  ('13300000-0000-0000-0000-000000000004', '13100000-0000-0000-0000-000000000004', 'admin'),
  ('13300000-0000-0000-0000-000000000005', '13100000-0000-0000-0000-000000000001', 'admin');

SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_league(), NULL::text, 'Unconfigured Finder has no public league');
SELECT is(public.list_party_finder_listings(), '[]'::jsonb, 'Unconfigured Finder has no public listings');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Recruitment League'], statement_timestamp());
RESET ROLE;
INSERT INTO public.party_finder_listings (id, group_id, league, title, roles, activity, schedule, gateway, language, loot_split, expires_at) VALUES
  ('13400000-0000-0000-0000-000000000001', '13300000-0000-0000-0000-000000000001', 'Recruitment League',
    'Public party', 'Support', 'T16 maps', '20:00 CET', 'Frankfurt', 'English', 'Even split', now() + interval '1 day'),
  ('13400000-0000-0000-0000-000000000002', '13300000-0000-0000-0000-000000000002', 'Standard',
    'Wrong league', 'Carry', 'T16 maps', '22:00 CET', 'Frankfurt', 'English', 'Even split', now() + interval '1 day');

SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_league(), 'Recruitment League', 'Legacy previews receive a verified public league');
SELECT ok(NOT has_table_privilege('anon', 'public.party_finder_public_leagues', 'SELECT'), 'The verification table stays private');
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 1, 'Only verified public listings are returned');
SELECT is(public.get_party_finder_listing('13400000-0000-0000-0000-000000000001')->>'title', 'Public party', 'Anonymous can open listing');
SELECT ok(NOT (public.get_party_finder_listing('13400000-0000-0000-0000-000000000001') ?| ARRAY['group_id','invite_code','contact_name']), 'Public projection omits private identifiers, invites and contact');
SELECT ok(NOT has_table_privilege('anon', 'public.party_finder_listings', 'SELECT'), 'Anonymous cannot read the listing base table');
SELECT ok(NOT has_function_privilege('anon', 'public.my_party_finder_applications()', 'EXECUTE'), 'Anonymous cannot query applications');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000001', true);
SELECT is(jsonb_array_length(public.my_party_finder_groups()), 1, 'Only the eligible managed group is shown');
SELECT is(public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000001', 'Public party', 'Support', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
), '13400000-0000-0000-0000-000000000001'::uuid, 'Renewal keeps the live listing link');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000002', 'Forbidden', 'Support', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
) $$, '42501', 'This party cannot publish a Finder listing', 'A different league cannot publish');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000005', 'Forbidden', 'Support', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
) $$, '42501', 'This party cannot publish a Finder listing', 'PoE1 league verification cannot qualify a PoE2 party');
SELECT throws_ok($$ SELECT public.apply_to_party_finder_listing(
  '13400000-0000-0000-0000-000000000001', 'My own group'
) $$, '42501', 'This listing is unavailable for applications', 'Current group members cannot apply');

SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000002', true);
SELECT lives_ok($$ SELECT public.apply_to_party_finder_listing('13400000-0000-0000-0000-000000000001', 'Support available') $$, 'Verified player can apply without a workspace');
SELECT lives_ok($$ SELECT public.apply_to_party_finder_listing('13400000-0000-0000-0000-000000000001', 'Retry') $$, 'Apply retries are idempotent');
SELECT is(jsonb_array_length(public.my_party_finder_applications()), 1, 'Applicant sees exactly one application');
SELECT is(public.my_party_finder_applications()->0->>'contact_name', NULL, 'Organizer contact waits for acceptance');
SELECT lives_ok($$ SELECT public.report_party_finder_listing('13400000-0000-0000-0000-000000000001', 'Test report') $$, 'Verified player can report');

SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000003', true);
SELECT is(public.my_party_finder_applications(), '[]'::jsonb, 'Unrelated users cannot view applications');
SELECT throws_ok($$ SELECT public.close_party_finder_listing('13400000-0000-0000-0000-000000000001') $$,
  '42501', 'Listing unavailable', 'Unrelated users cannot close the listing');
SELECT ok(NOT has_function_privilege('authenticated', 'public.moderate_party_finder_listing(uuid,boolean)', 'EXECUTE'), 'Moderation is service-only');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_finder_reports', 'SELECT'), 'Reports are service-only');
SELECT ok(NOT has_table_privilege('authenticated', 'public.party_finder_suspended_groups', 'DELETE'), 'Clients cannot lift suspensions');
SELECT is(public.my_party_finder_groups()->0->>'id', '13300000-0000-0000-0000-000000000003', 'A verified one-member legacy party is eligible');
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 1, 'Eligibility alone does not publish a listing');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000003', E' \t\n ', 'Carry', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
) $$, '23502', NULL, 'A whitespace-only public listing name is rejected');
SELECT lives_ok($$ SELECT set_config('test.finder_listing_id', public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000003', 'Public name', 'Carry', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
)::text, true) $$, 'A verified founder can explicitly publish without prior admission');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_listing_id')::uuid)->>'title', 'Public name', 'The new listing uses its explicit public name');

SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000004', true);
SELECT is(public.my_party_finder_groups(), '[]'::jsonb, 'An unverified admin has no eligible parties');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000004', 'Forbidden', 'Support', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
) $$, '42501', 'This party cannot publish a Finder listing', 'An unverified admin cannot publish');

SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000001', true);
SELECT is(public.my_party_finder_applications()->0->>'contact_name', NULL, 'Organizer initially sees only application content');
SELECT lives_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications()->0->>'id')::uuid, 'accepted'
) $$, 'Group admin can accept');
SELECT is(public.my_party_finder_applications()->0->>'contact_name', 'Applicant#2222', 'Acceptance reveals applicant account to accepting organizer');
SELECT throws_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications()->0->>'id')::uuid, 'played_again'
) $$, 'P0001', 'This action is unavailable for the application', 'A repeat run requires a trial first');
SELECT lives_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications()->0->>'id')::uuid, 'trial_played'
) $$, 'Organizer can count a played trial');
SELECT lives_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications()->0->>'id')::uuid, 'played_again'
) $$, 'Organizer can count a second run');

SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000002', true);
SELECT is(public.my_party_finder_applications()->0->>'contact_name', 'Organizer#1111', 'Acceptance reveals organizer account to applicant');
SELECT ok(NOT public.is_group_member('13300000-0000-0000-0000-000000000001'), 'Acceptance grants no workspace membership');
SELECT lives_ok($$ SELECT public.decide_party_finder_application(
  (public.my_party_finder_applications()->0->>'id')::uuid, 'withdraw'
) $$, 'Applicant can withdraw');
SELECT is(public.my_party_finder_applications()->0->>'contact_name', NULL, 'Withdrawal removes organizer contact');

RESET ROLE;
UPDATE public.party_finder_listings SET expires_at = now() - interval '1 day'
WHERE id = '13400000-0000-0000-0000-000000000001';
SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_listing('13400000-0000-0000-0000-000000000001'), NULL::jsonb, 'Expired listing disappears from the public board');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT lives_ok($$ SELECT public.moderate_party_finder_listing(current_setting('test.finder_listing_id')::uuid) $$,
  'Service moderator can take down a listing without suspending its party');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13100000-0000-0000-0000-000000000003', true);
SELECT is(public.get_party_finder_listing(current_setting('test.finder_listing_id')::uuid), NULL::jsonb, 'A taken-down listing is no longer public');
SELECT lives_ok($$ SELECT set_config('test.finder_replacement_id', public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000003', 'Replacement', 'Carry', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
)::text, true) $$, 'A takedown alone does not prevent explicit republishing');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT lives_ok($$ SELECT public.moderate_party_finder_listing(current_setting('test.finder_listing_id')::uuid, true) $$,
  'Service moderator can suspend a party using a historical listing');
SELECT ok((SELECT closed_at IS NOT NULL FROM public.party_finder_listings WHERE id = current_setting('test.finder_replacement_id')::uuid), 'Suspension closes the replacement listing');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.my_party_finder_groups(), '[]'::jsonb, 'Suspended parties disappear from publishing choices');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '13300000-0000-0000-0000-000000000003', 'Forbidden', 'Support', 'T16 maps',
  '20:00 CET', 'Frankfurt', 'English', 'Even split'
) $$, '42501', 'This party cannot publish a Finder listing', 'A suspended party cannot republish');
SELECT is(public.list_party_finder_listings(), '[]'::jsonb, 'Suspended listings remain off the public board');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
