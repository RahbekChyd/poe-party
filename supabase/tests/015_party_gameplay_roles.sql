BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(15);

INSERT INTO auth.users (id, email) VALUES
  ('17000000-0000-0000-0000-000000000001', 'role-admin@example.invalid'),
  ('17000000-0000-0000-0000-000000000002', 'role-member@example.invalid'),
  ('17000000-0000-0000-0000-000000000003', 'role-outsider@example.invalid');

INSERT INTO public.users (id, poe_account_name) VALUES
  ('17000000-0000-0000-0000-000000000001', 'RoleAdmin#0001'),
  ('17000000-0000-0000-0000-000000000002', 'RoleMember#0002'),
  ('17000000-0000-0000-0000-000000000003', 'RoleOutsider#0003');

SELECT set_config('app.allowed_poe2_accounts', '*', true);
INSERT INTO public.groups (id, name, invite_code, created_by, game, league, is_solo) VALUES
  ('27000000-0000-0000-0000-000000000001', 'PoE 1 group', 'role0001', '17000000-0000-0000-0000-000000000001', 'poe1', 'Test League', false),
  ('27000000-0000-0000-0000-000000000002', 'PoE 2 group', 'role0002', '17000000-0000-0000-0000-000000000003', 'poe2', 'Test League', false),
  ('27000000-0000-0000-0000-000000000003', 'Solo group', 'role0003', '17000000-0000-0000-0000-000000000001', 'poe1', 'Test League', true);

INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000001', 'admin'),
  ('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', 'viewer'),
  ('27000000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-000000000003', 'admin'),
  ('27000000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-000000000002', 'editor'),
  ('27000000-0000-0000-0000-000000000003', '17000000-0000-0000-0000-000000000001', 'admin');

SELECT ok(NOT has_function_privilege('anon', 'public.set_party_gameplay_role(uuid,uuid,text)', 'EXECUTE'), 'Gameplay role writes require authentication');
SELECT ok(NOT has_column_privilege('authenticated', 'public.group_members', 'gameplay_role', 'UPDATE'), 'There is no direct gameplay role update');
SELECT ok(NOT has_column_privilege('authenticated', 'public.group_members', 'gameplay_role', 'INSERT'), 'There is no direct gameplay role insert');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '17000000-0000-0000-0000-000000000002', true);

SELECT is(public.set_party_gameplay_role('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', E'\t Aura support \n'),
  'Aura support', 'A viewer can set their own label and whitespace is trimmed');
SELECT is((SELECT role::text FROM public.group_members WHERE group_id = '27000000-0000-0000-0000-000000000001' AND user_id = '17000000-0000-0000-0000-000000000002'),
  'viewer', 'The gameplay role does not affect workspace permissions');
SELECT is(public.set_party_gameplay_role('27000000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-000000000002', 'Mapper'),
  'Mapper', 'PoE 2 members can set a different label for their group');
SELECT throws_ok($$ SELECT public.set_party_gameplay_role('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000001', 'Carry') $$,
  '42501', 'Gameplay role cannot be changed for this member', 'A viewer cannot edit a co-member label');
SELECT throws_ok($$ SELECT public.set_party_gameplay_role('27000000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-000000000003', 'Carry') $$,
  '42501', 'Gameplay role cannot be changed for this member', 'An editor cannot edit a co-member label');
SELECT throws_ok($$ SELECT public.set_party_gameplay_role('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', repeat('a', 41)) $$,
  '22023', 'Gameplay role must be at most 40 characters', 'The database enforces the length limit');

SELECT set_config('request.jwt.claim.sub', '17000000-0000-0000-0000-000000000001', true);
SELECT is(public.set_party_gameplay_role('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', 'Curse support'),
  'Curse support', 'A group admin can update a group member label');
SELECT is(public.set_party_gameplay_role('27000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', E'  \t'),
  NULL::text, 'A whitespace-only label clears the stored value');
SELECT throws_ok($$ SELECT public.set_party_gameplay_role('27000000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-000000000002', 'Carry') $$,
  '42501', 'Gameplay role cannot be changed for this member', 'An admin cannot edit the same person in another group');
SELECT throws_ok($$ SELECT public.set_party_gameplay_role('27000000-0000-0000-0000-000000000003', '17000000-0000-0000-0000-000000000001', 'Carry') $$,
  '42501', 'Gameplay role cannot be changed for this member', 'Solo workspaces do not have party roles');
WITH changed AS (
  UPDATE public.group_members SET role = 'editor'
  WHERE group_id = '27000000-0000-0000-0000-000000000001' AND user_id = '17000000-0000-0000-0000-000000000002'
  RETURNING role::text
)
SELECT is((SELECT role FROM changed), 'editor', 'The existing admin workspace-permission update still works');

SELECT set_config('request.jwt.claim.sub', '17000000-0000-0000-0000-000000000003', true);
SELECT is((SELECT count(*) FROM public.group_members WHERE group_id = '27000000-0000-0000-0000-000000000001'),
  0::bigint, 'Workspace role labels remain behind same-group reads');

SELECT * FROM finish();
ROLLBACK;
