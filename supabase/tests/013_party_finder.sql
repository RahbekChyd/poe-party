BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(30);

INSERT INTO auth.users (id, email) VALUES
  ('13100000-0000-0000-0000-000000000001', 'finder-organizer@example.invalid'),
  ('13100000-0000-0000-0000-000000000002', 'finder-applicant@example.invalid'),
  ('13100000-0000-0000-0000-000000000003', 'finder-unrelated@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('13100000-0000-0000-0000-000000000001', 'Organizer#1111', '13200000-0000-0000-0000-000000000001'),
  ('13100000-0000-0000-0000-000000000002', 'Applicant#2222', '13200000-0000-0000-0000-000000000002'),
  ('13100000-0000-0000-0000-000000000003', 'Unrelated#3333', '13200000-0000-0000-0000-000000000003');
INSERT INTO public.groups (id, name, invite_code, created_by, league) VALUES
  ('13300000-0000-0000-0000-000000000001', 'Private workspace', 'finder11', '13100000-0000-0000-0000-000000000001', 'Pilot League'),
  ('13300000-0000-0000-0000-000000000002', 'Wrong league', 'finder22', '13100000-0000-0000-0000-000000000001', 'Standard');
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('13300000-0000-0000-0000-000000000001', '13100000-0000-0000-0000-000000000001', 'admin'),
  ('13300000-0000-0000-0000-000000000002', '13100000-0000-0000-0000-000000000001', 'admin');
INSERT INTO public.party_finder_pilot (league) VALUES ('Pilot League');
INSERT INTO public.party_finder_pilot_groups (group_id) VALUES
  ('13300000-0000-0000-0000-000000000001'), ('13300000-0000-0000-0000-000000000002');
INSERT INTO public.party_finder_listings (id, group_id, league, title, roles, activity, schedule, gateway, language, loot_split, expires_at) VALUES
  ('13400000-0000-0000-0000-000000000001', '13300000-0000-0000-0000-000000000001', 'Pilot League',
    'Public party', 'Support', 'T16 maps', '20:00 CET', 'Frankfurt', 'English', 'Even split', now() + interval '1 day'),
  ('13400000-0000-0000-0000-000000000002', '13300000-0000-0000-0000-000000000002', 'Standard',
    'Outside pilot', 'Carry', 'T16 maps', '22:00 CET', 'Frankfurt', 'English', 'Even split', now() + interval '1 day');

SET LOCAL ROLE anon;
SELECT is(jsonb_array_length(public.list_party_finder_listings()), 1, 'Only the configured pilot league is public');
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
) $$, '42501', 'This group is outside the Finder pilot', 'A different league cannot publish');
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
SELECT is(public.list_party_finder_listings(), '[]'::jsonb, 'Expired listing disappears from the public board');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT lives_ok($$ SELECT public.moderate_party_finder_listing('13400000-0000-0000-0000-000000000001', true) $$,
  'Service moderator can take down a listing and suspend the group');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
