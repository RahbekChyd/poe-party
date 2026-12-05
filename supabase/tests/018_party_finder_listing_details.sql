BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(43);

INSERT INTO auth.users (id, email) VALUES
  ('18100000-0000-0000-0000-000000000001', 'listing-organizer@example.invalid'),
  ('18100000-0000-0000-0000-000000000002', 'listing-outsider@example.invalid');
INSERT INTO public.users (id, poe_account_name, poe_account_sub) VALUES
  ('18100000-0000-0000-0000-000000000001', 'ListingOrganizer#1111', '18200000-0000-0000-0000-000000000001'),
  ('18100000-0000-0000-0000-000000000002', 'ListingOutsider#2222', '18200000-0000-0000-0000-000000000002');
INSERT INTO public.groups (id, name, invite_code, created_by, league) VALUES
  ('18300000-0000-0000-0000-000000000001', 'Public party', 'listing-aa', '18100000-0000-0000-0000-000000000001', 'Public Listing League'),
  ('18300000-0000-0000-0000-000000000002', 'Private party', 'listing-bb', '18100000-0000-0000-0000-000000000001', 'Private Listing League (PL12345)');
INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('18300000-0000-0000-0000-000000000001', '18100000-0000-0000-0000-000000000001', 'admin'),
  ('18300000-0000-0000-0000-000000000002', '18100000-0000-0000-0000-000000000001', 'admin');

SELECT set_config('test.finder_details', $payload$
  {
    "roles": ["aurabot", "mapper"],
    "play_times": [{"days": [1, 5], "start": "22:30", "end": "01:00"}],
    "time_zone": "Europe/Copenhagen",
    "region": "europe",
    "languages": ["en", "de"],
    "other": "  Bring a mapping build.  "
  }
$payload$, true);

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_public_leagues(ARRAY['Public Listing League'], statement_timestamp());
RESET ROLE;

SELECT ok(NOT has_function_privilege('anon', 'public.publish_party_finder_listing_details(uuid,text,jsonb)', 'EXECUTE'),
  'Anonymous viewers cannot call the structured publishing RPC');
SELECT ok(NOT has_function_privilege('authenticated', 'public.write_party_finder_listing(uuid,text,text,text,text,text,text,text,jsonb)', 'EXECUTE'),
  'Organizers cannot bypass structured validation through the shared writer');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '18100000-0000-0000-0000-000000000001', true);
SELECT lives_ok($$ SELECT set_config('test.finder_public_id', public.publish_party_finder_listing(
  '18300000-0000-0000-0000-000000000001', 'Legacy listing', 'Support', 'T16 maps',
  'Evenings', 'Frankfurt', 'English', 'Even split'
)::text, true) $$, 'An older client can still create a listing');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details',
  'null'::jsonb, 'Legacy listings have no structured details');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'activity',
  'T16 maps', 'Legacy activity remains readable');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'loot_split',
  'Even split', 'Legacy loot split remains readable');

SELECT is(public.publish_party_finder_listing_details(
  '18300000-0000-0000-0000-000000000001', '  New listing  ', current_setting('test.finder_details')::jsonb
), current_setting('test.finder_public_id')::uuid, 'Updating a legacy listing to structured details keeps its link');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'title',
  'New listing', 'Structured publishing trims the listing title');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details',
  current_setting('test.finder_details')::jsonb || '{"other":"Bring a mapping build."}'::jsonb,
  'Roles, overnight play times, time zone, region, languages, and Other round-trip');
SELECT is(public.my_party_finder_groups('Public Listing League')->0->'listing'->'details'->>'other',
  'Bring a mapping build.', 'The organizer view returns the structured details for editing');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'loot_split',
  '', 'New listings do not require a separate loot split');

WITH listing AS (
  SELECT public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid) AS fields
)
SELECT is(public.publish_party_finder_listing(
  '18300000-0000-0000-0000-000000000001', 'Legacy rename', fields->>'roles', fields->>'activity',
  fields->>'schedule', fields->>'gateway', fields->>'language', fields->>'loot_split'
), current_setting('test.finder_public_id')::uuid, 'A stale client can rename and renew using matching summaries') FROM listing;
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details',
  current_setting('test.finder_details')::jsonb || '{"other":"Bring a mapping build."}'::jsonb,
  'A stale renewal preserves the modern details');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing(
  '18300000-0000-0000-0000-000000000001', 'Legacy rewrite', 'Anything', 'Maps',
  'Evenings', 'Frankfurt', 'English', 'Even split'
) $$, '22023', 'Refresh Finder to edit this listing', 'An incompatible legacy edit cannot overwrite structured details');

SELECT throws_ok(format(
  'SELECT public.publish_party_finder_listing_details(%L, %L, %L::jsonb)',
  '18300000-0000-0000-0000-000000000001', 'Rejected listing',
  current_setting('test.finder_details')::jsonb || invalid.patch
), '22023', 'Enter valid Finder listing details', invalid.description)
FROM (VALUES
  ('{"roles":[]}'::jsonb, 'At least one role is required'),
  ('{"roles":["aurabot","aurabot"]}'::jsonb, 'Role choices must be distinct'),
  ('{"roles":["unknown"]}'::jsonb, 'Role IDs must come from the supported choices'),
  ('{"roles":["carry","mapper","bosser","aurabot","cursebot","mana_guardian","crybot","banner_fortify","link_support"]}'::jsonb,
    'Role choices are bounded'),
  ('{"languages":["de","de"]}'::jsonb, 'Language choices must be distinct'),
  ('{"languages":["en","de","fr","es","pt","ru","pl"]}'::jsonb, 'Language choices are bounded'),
  ('{"region":"Frankfurt"}'::jsonb, 'The region must be a broad supported region'),
  ('{"time_zone":"Not/AZone"}'::jsonb, 'Scheduled play requires a recognized time zone'),
  ('{"play_times":"Mon"}'::jsonb, 'Play times must be an array'),
  ('{"play_times":[null]}'::jsonb, 'A play window must be an object'),
  ('{"play_times":[{"days":[1,1],"start":"18:00","end":"19:00"}]}'::jsonb, 'Each window uses distinct weekdays'),
  ('{"play_times":[{"days":[0],"start":"18:00","end":"19:00"}]}'::jsonb, 'Weekdays use the Monday to Sunday numbering'),
  ('{"play_times":[{"days":[1],"start":"18:15","end":"19:00"}]}'::jsonb, 'Play times use half-hour slots'),
  ('{"play_times":[{"days":[1],"start":"18:00","end":"18:00"}]}'::jsonb, 'A play window needs a different end time'),
  (jsonb_build_object('play_times', jsonb_build_array(
    '{"days":[1],"start":"18:00","end":"19:00"}'::jsonb,
    '{"days":[2],"start":"18:00","end":"19:00"}'::jsonb,
    '{"days":[3],"start":"18:00","end":"19:00"}'::jsonb,
    '{"days":[4],"start":"18:00","end":"19:00"}'::jsonb,
    '{"days":[5],"start":"18:00","end":"19:00"}'::jsonb)), 'Play windows are bounded'),
  (jsonb_build_object('other', repeat('x', 1001)), 'Other respects the character limit'),
  ('{"invite_code":"example"}'::jsonb, 'Unknown detail keys cannot become public listing fields')
) AS invalid(patch, description);
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'title', 'Legacy rename',
  'A rejected update leaves the live listing intact');

SELECT is(public.publish_party_finder_listing_details(
  '18300000-0000-0000-0000-000000000001', 'Flexible party',
  (current_setting('test.finder_details')::jsonb - 'other') || '{"play_times":[]}'::jsonb
), current_setting('test.finder_public_id')::uuid, 'A flexible schedule and missing Other may be published');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details'->>'other',
  '', 'Omitted Other becomes empty text');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details'->>'time_zone',
  'UTC', 'Flexible schedules do not publish the organizer’s inferred time zone');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->>'schedule',
  'Flexible', 'Legacy clients can still display a flexible schedule');

SELECT throws_ok($$ SELECT public.publish_party_finder_listing_details(
  '18300000-0000-0000-0000-000000000002', 'Private listing', current_setting('test.finder_details')::jsonb
) $$, '42501', 'This party cannot publish a Finder listing', 'Structured posting requires verification for the private league');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.sync_party_finder_account_leagues(
  '18100000-0000-0000-0000-000000000001', ARRAY['Private Listing League (PL12345)'], statement_timestamp());
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT lives_ok($$ SELECT set_config('test.finder_private_id', public.publish_party_finder_listing_details(
  '18300000-0000-0000-0000-000000000002', 'Private listing', current_setting('test.finder_details')::jsonb
)::text, true) $$, 'A verified admin can publish structured private listings');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_private_id')::uuid)->'details'->>'region',
  'europe', 'A same-league account can read private structured details');
SELECT set_config('request.jwt.claim.sub', '18100000-0000-0000-0000-000000000002', true);
SELECT is(public.get_party_finder_listing(current_setting('test.finder_private_id')::uuid), NULL::jsonb,
  'Another account cannot read private structured details');
SELECT throws_ok($$ SELECT public.publish_party_finder_listing_details(
  '18300000-0000-0000-0000-000000000001', 'Unauthorised edit', current_setting('test.finder_details')::jsonb
) $$, '42501', 'This party cannot publish a Finder listing', 'Structured publishing retains workspace admin checks');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is(public.get_party_finder_listing(current_setting('test.finder_public_id')::uuid)->'details'->>'region',
  'europe', 'Guests can open public structured details');
SELECT is(public.get_party_finder_listing(current_setting('test.finder_private_id')::uuid), NULL::jsonb,
  'Guests cannot read private structured details');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
