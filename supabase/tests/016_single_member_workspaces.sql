BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(11);

INSERT INTO auth.users (id, email) VALUES
  ('18000000-0000-0000-0000-000000000001', 'single-founder@example.invalid'),
  ('18000000-0000-0000-0000-000000000002', 'single-teammate@example.invalid');
INSERT INTO public.users (id, poe_account_name) VALUES
  ('18000000-0000-0000-0000-000000000001', 'Founder#1801'),
  ('18000000-0000-0000-0000-000000000002', 'Teammate#1802');

SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('28000000-0000-0000-0000-000000000001', 'Legacy PoE2 workspace', 'team0001', '18000000-0000-0000-0000-000000000001', 'poe2', 'Test League', true);
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('28000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000001', 'admin');

SELECT ok(NOT has_function_privilege('anon', 'public.my_workspaces_are_single_member()', 'EXECUTE'), 'Membership eligibility is authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-000000000002', true);
SELECT is(public.my_workspaces_are_single_member(), false, 'An account without workspaces has no eligibility');

SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-000000000001', true);
SELECT is(public.my_workspaces_are_single_member(), true, 'One one-member workspace qualifies');
SELECT lives_ok($$ SELECT set_config('test.founder_group_id',
  (public.create_group_with_owner('New party', 'poe1', 'Test League')).id::text, true) $$,
  'A new party needs only its founder');
SELECT is((SELECT count(*) FROM public.group_members WHERE group_id = current_setting('test.founder_group_id')::uuid), 1::bigint,
  'The new party has one member');
SELECT is(public.my_workspaces_are_single_member(), true, 'Several one-member workspaces across games qualify');

SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-000000000002', true);
SELECT is(public.join_group_by_invite('team0001'), '28000000-0000-0000-0000-000000000001'::uuid,
  'An invitation can be redeemed for a legacy solo workspace');
SELECT is(public.my_workspaces_are_single_member(), false, 'An invitee with a teammate is ineligible');

SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-000000000001', true);
SELECT is((SELECT count(*) FROM public.group_members WHERE group_id = current_setting('test.founder_group_id')::uuid), 1::bigint,
  'The founder still has their one-person PoE1 party');
SELECT is(public.my_workspaces_are_single_member(), false, 'A teammate in the other workspace suppresses eligibility');

RESET ROLE;
DELETE FROM public.group_members WHERE group_id = '28000000-0000-0000-0000-000000000001'
  AND user_id = '18000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(public.my_workspaces_are_single_member(), true, 'Eligibility returns after the teammate leaves');

SELECT * FROM finish();
ROLLBACK;
