BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('51100000-0000-0000-0000-000000000001', 'discord-admin@example.invalid'),
  ('51100000-0000-0000-0000-000000000002', 'discord-viewer@example.invalid'),
  ('51100000-0000-0000-0000-000000000003', 'discord-unverified@example.invalid'),
  ('51100000-0000-0000-0000-000000000004', 'discord-coadmin@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('51100000-0000-0000-0000-000000000001', 'DiscordAdmin#1111', '51200000-0000-0000-0000-000000000001'),
  ('51100000-0000-0000-0000-000000000002', 'DiscordViewer#1112', '51200000-0000-0000-0000-000000000002'),
  ('51100000-0000-0000-0000-000000000003', 'DiscordUnverified#1113', NULL),
  ('51100000-0000-0000-0000-000000000004', 'DiscordCoAdmin#1114', '51200000-0000-0000-0000-000000000004');
INSERT INTO public.groups (id, name, invite_code, created_by, league, game) VALUES
  ('51300000-0000-0000-0000-000000000001', 'Discord Public', 'disca-01', '51100000-0000-0000-0000-000000000001', 'Trade League', 'poe1'),
  ('51300000-0000-0000-0000-000000000002', 'Discord Private', 'disca-02', '51100000-0000-0000-0000-000000000001', 'Test Private (PL99)', 'poe1'),
  ('51300000-0000-0000-0000-000000000003', 'Discord Expired', 'disca-03', '51100000-0000-0000-0000-000000000001', 'Trade League', 'poe1'),
  ('51300000-0000-0000-0000-000000000004', 'Discord Suspended', 'disca-04', '51100000-0000-0000-0000-000000000001', 'Trade League', 'poe1'),
  ('51300000-0000-0000-0000-000000000005', 'Discord Other', 'disca-05', '51100000-0000-0000-0000-000000000001', 'Trade League', 'poe1');
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('51300000-0000-0000-0000-000000000001', '51100000-0000-0000-0000-000000000001', 'admin'),
  ('51300000-0000-0000-0000-000000000001', '51100000-0000-0000-0000-000000000002', 'viewer'),
  ('51300000-0000-0000-0000-000000000001', '51100000-0000-0000-0000-000000000003', 'admin'),
  ('51300000-0000-0000-0000-000000000001', '51100000-0000-0000-0000-000000000004', 'admin'),
  ('51300000-0000-0000-0000-000000000002', '51100000-0000-0000-0000-000000000001', 'admin'),
  ('51300000-0000-0000-0000-000000000003', '51100000-0000-0000-0000-000000000001', 'admin'),
  ('51300000-0000-0000-0000-000000000004', '51100000-0000-0000-0000-000000000001', 'admin'),
  ('51300000-0000-0000-0000-000000000005', '51100000-0000-0000-0000-000000000001', 'admin');
INSERT INTO public.party_finder_listings (id, group_id, league, title, roles, activity, schedule,
  gateway, language, loot_split, expires_at, details)
SELECT replace(g.id::text, '5130', '5140')::UUID, g.id, g.league, 'Recruiting', 'Carry', 'Mapping', 'Flexible',
  'Global', 'English', 'Even', statement_timestamp() + CASE WHEN g.name = 'Discord Expired'
  THEN INTERVAL '-1 hour' ELSE INTERVAL '1 day' END,
  '{"roles":["carry"],"other":"Public listing notes stay on the site"}'::JSONB
FROM public.groups g WHERE g.invite_code LIKE 'disca-%';
INSERT INTO public.party_finder_suspended_groups (group_id) VALUES ('51300000-0000-0000-0000-000000000004');

SELECT ok(NOT has_table_privilege('authenticated', 'public.party_finder_discord_posts', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.party_finder_discord_cooldowns', 'UPDATE'),
  'Receipts and limits cannot be accessed through direct database grants');
SELECT ok(NOT has_function_privilege('anon', 'public.party_finder_discord_status(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.claim_party_finder_discord_post(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.finish_party_finder_discord_post(uuid,text)', 'EXECUTE'),
  'Browser users cannot supply an actor to claim a post or write provider status');

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Trade League'], statement_timestamp());
SELECT is(public.party_finder_discord_status('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000001'), 'ready', 'Current verified organizer can post');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000002')->>'status', 'unavailable', 'Viewer cannot post on behalf of the workspace');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000003')->>'status', 'unavailable', 'An organizer without a verified PoE identity cannot post');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000005',
  '51100000-0000-0000-0000-000000000004')->>'status', 'unavailable', 'An organizer cannot post another workspace listing');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000002',
  '51100000-0000-0000-0000-000000000001')->>'status', 'unavailable', 'Private league listings cannot be relayed');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000003',
  '51100000-0000-0000-0000-000000000001')->>'status', 'unavailable', 'Expired listings cannot be relayed');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000004',
  '51100000-0000-0000-0000-000000000001')->>'status', 'unavailable', 'Suspended groups cannot relay listings');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000001'), '{"status":"claimed","league":"Trade League","roles":["carry"]}'::JSONB,
  'The first accepted claim returns only public league and structured roles');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000004')->>'status', 'uncertain', 'A different admin cannot repeat an uncertain post');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000005',
  '51100000-0000-0000-0000-000000000001')->>'status', 'unavailable', 'The organizer cooldown covers multiple groups');
SELECT ok(public.finish_party_finder_discord_post('51400000-0000-0000-0000-000000000001', 'posted'),
  'Only the relay records a confirmed send');
SELECT isnt(public.finish_party_finder_discord_post('51400000-0000-0000-0000-000000000001', 'rejected'), true,
  'A late result cannot overwrite a confirmed send');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000001')->>'status', 'posted', 'Repeated calls return the existing receipt');
RESET ROLE;

UPDATE public.party_finder_listings SET closed_at = statement_timestamp()
WHERE id = '51400000-0000-0000-0000-000000000001';
INSERT INTO public.party_finder_listings (
  id, group_id, league, title, roles, activity, schedule, gateway, language, loot_split, expires_at
) VALUES (
  '51400000-0000-0000-0000-000000000006', '51300000-0000-0000-0000-000000000001', 'Trade League',
  'Recruiting again', 'Carry', 'Mapping', 'Flexible', 'Global', 'English', 'Even', statement_timestamp() + INTERVAL '1 day'
);

SET LOCAL ROLE service_role;
SELECT is(public.party_finder_discord_status('51400000-0000-0000-0000-000000000001',
  '51100000-0000-0000-0000-000000000001'), 'unavailable', 'Closed listings cannot use the relay even with a receipt');
SELECT is(public.claim_party_finder_discord_post('51400000-0000-0000-0000-000000000006',
  '51100000-0000-0000-0000-000000000004')->>'status', 'unavailable', 'The workspace cooldown survives replacement and organizer switches');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
