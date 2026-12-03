-- Structured listings keep the legacy display fields available during rollout.
ALTER TABLE public.party_finder_listings
  ADD COLUMN details JSONB CHECK (details IS NULL OR jsonb_typeof(details) = 'object'),
  DROP CONSTRAINT party_finder_listings_activity_check,
  DROP CONSTRAINT party_finder_listings_loot_split_check,
  ADD CONSTRAINT party_finder_listings_activity_check
    CHECK (char_length(activity) BETWEEN 1 AND 100 OR (details IS NOT NULL AND activity = '')),
  ADD CONSTRAINT party_finder_listings_loot_split_check
    CHECK (char_length(loot_split) BETWEEN 1 AND 240 OR (details IS NOT NULL AND loot_split = ''));

CREATE OR REPLACE FUNCTION public.party_finder_listing_fields(p_listing public.party_finder_listings)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', p_listing.id, 'game', 'poe1', 'league', p_listing.league,
    'is_private', NOT (p_listing.league = ANY(public.party_finder_public_league_names())),
    'title', p_listing.title, 'roles', p_listing.roles, 'activity', p_listing.activity,
    'schedule', p_listing.schedule, 'gateway', p_listing.gateway, 'language', p_listing.language,
    'loot_split', p_listing.loot_split, 'details', p_listing.details, 'expires_at', p_listing.expires_at
  );
$$;

CREATE FUNCTION public.write_party_finder_listing(
  p_group_id UUID, p_title TEXT, p_roles TEXT, p_activity TEXT, p_schedule TEXT,
  p_gateway TEXT, p_language TEXT, p_loot_split TEXT, p_details JSONB
)
RETURNS UUID LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_league TEXT;
  v_title TEXT := NULLIF(regexp_replace(p_title, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_listing public.party_finder_listings;
BEGIN
  SELECT league INTO v_league FROM public.groups WHERE id = p_group_id FOR UPDATE;
  IF NOT public.is_group_admin(p_group_id)
    OR NOT public.party_finder_eligible_group(p_group_id, v_league)
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'This party cannot publish a Finder listing' USING ERRCODE = '42501'; END IF;

  p_roles := btrim(p_roles);
  p_activity := btrim(p_activity);
  p_schedule := btrim(p_schedule);
  p_gateway := btrim(p_gateway);
  p_language := btrim(p_language);
  p_loot_split := btrim(p_loot_split);

  SELECT * INTO v_listing FROM public.party_finder_listings
    WHERE group_id = p_group_id AND closed_at IS NULL FOR UPDATE;

  IF p_details IS NULL AND v_listing.details IS NOT NULL AND v_listing.league = v_league THEN
    IF ROW(p_roles, p_activity, p_schedule, p_gateway, p_language, p_loot_split)
      IS DISTINCT FROM ROW(v_listing.roles, v_listing.activity, v_listing.schedule,
        v_listing.gateway, v_listing.language, v_listing.loot_split)
    THEN RAISE EXCEPTION 'Refresh Finder to edit this listing' USING ERRCODE = '22023'; END IF;
    p_details := v_listing.details;
  END IF;

  IF v_listing.id IS NOT NULL AND v_listing.moderated_at IS NULL
    AND v_listing.league = v_league AND v_listing.expires_at > statement_timestamp() THEN
    UPDATE public.party_finder_listings SET title = v_title, roles = p_roles,
      activity = p_activity, schedule = p_schedule, gateway = p_gateway,
      language = p_language, loot_split = p_loot_split, details = p_details,
      expires_at = statement_timestamp() + INTERVAL '7 days'
    WHERE id = v_listing.id;
  ELSE
    IF (SELECT count(*) FROM public.party_finder_listings
      WHERE group_id = p_group_id AND created_at > statement_timestamp() - INTERVAL '1 day') >= 3
    THEN RAISE EXCEPTION 'This group has reached its daily listing limit'; END IF;
    UPDATE public.party_finder_listings SET closed_at = statement_timestamp() WHERE id = v_listing.id;
    INSERT INTO public.party_finder_listings (
      group_id, league, title, roles, activity, schedule, gateway, language, loot_split, details, expires_at
    ) VALUES (
      p_group_id, v_league, v_title, p_roles, p_activity, p_schedule, p_gateway, p_language,
      p_loot_split, p_details, statement_timestamp() + INTERVAL '7 days'
    ) RETURNING id INTO v_listing.id;
  END IF;
  RETURN v_listing.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_party_finder_listing(
  p_group_id UUID, p_title TEXT, p_roles TEXT, p_activity TEXT, p_schedule TEXT,
  p_gateway TEXT, p_language TEXT, p_loot_split TEXT
)
RETURNS UUID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.write_party_finder_listing(
    p_group_id, p_title, p_roles, p_activity, p_schedule, p_gateway, p_language, p_loot_split, NULL
  );
$$;

CREATE FUNCTION public.party_finder_valid_choices(
  p_values JSONB, p_allowed JSONB, p_limit INTEGER
)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN jsonb_typeof(p_values) = 'array' THEN
    jsonb_array_length(p_values) BETWEEN 1 AND p_limit
    AND p_values <@ p_allowed
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_values) AS choices(value)
      GROUP BY choices.value HAVING count(*) > 1
    )
  ELSE false END;
$$;

CREATE FUNCTION public.publish_party_finder_listing_details(
  p_group_id UUID, p_title TEXT, p_details JSONB
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_roles JSONB := '["carry","mapper","bosser","aurabot","cursebot","mana_guardian","crybot",
    "banner_fortify","link_support","debuff_support","mine_support","culler","resetter","map_prep",
    "trader","flexible"]';
  v_languages JSONB := '["en","de","fr","es","pt","ru","pl","uk","it","zh","ja","ko","th","vi","tr","other"]';
  v_regions JSONB := '["north_america","south_america","europe","asia","oceania","africa","flexible"]';
  v_time_pattern TEXT := '^([01][0-9]|2[0-3]):(00|30)$';
  v_days TEXT[] := ARRAY['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  v_time_zone TEXT;
  v_other TEXT;
  v_slot JSONB;
  v_roles_summary TEXT;
  v_schedule_summary TEXT;
  v_language_summary TEXT;
BEGIN
  IF jsonb_typeof(p_details) IS DISTINCT FROM 'object'
    OR octet_length(p_details::TEXT) > 8192
  THEN RAISE EXCEPTION 'Enter valid Finder listing details' USING ERRCODE = '22023'; END IF;

  IF p_details - ARRAY['roles','play_times','time_zone','region','languages','other'] <> '{}'::JSONB
    OR NOT public.party_finder_valid_choices(p_details->'roles', v_roles, 8)
    OR NOT public.party_finder_valid_choices(p_details->'languages', v_languages, 6)
    OR NOT coalesce(v_regions @> (p_details->'region'), false)
    OR jsonb_typeof(p_details->'region') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_details->'play_times') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_details->'time_zone') IS DISTINCT FROM 'string'
    OR (p_details ? 'other' AND jsonb_typeof(p_details->'other') IS DISTINCT FROM 'string')
  THEN RAISE EXCEPTION 'Enter valid Finder listing details' USING ERRCODE = '22023'; END IF;

  v_time_zone := CASE WHEN jsonb_array_length(p_details->'play_times') = 0 THEN 'UTC'
    ELSE p_details->>'time_zone' END;
  v_other := coalesce(regexp_replace(p_details->>'other', '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  IF jsonb_array_length(p_details->'play_times') > 4
    OR char_length(v_other) > 1000
    OR char_length(v_time_zone) > 64
    OR (v_time_zone <> 'UTC' AND (
      v_time_zone !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+$'
      OR v_time_zone ~ '^(posix|right)/'
      OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_time_zone)
    ))
  THEN RAISE EXCEPTION 'Enter valid Finder listing details' USING ERRCODE = '22023'; END IF;

  FOR v_slot IN SELECT value FROM jsonb_array_elements(p_details->'play_times') LOOP
    IF jsonb_typeof(v_slot) IS DISTINCT FROM 'object'
    THEN RAISE EXCEPTION 'Enter valid Finder listing details' USING ERRCODE = '22023'; END IF;
    IF v_slot - ARRAY['days','start','end'] <> '{}'::JSONB
      OR NOT public.party_finder_valid_choices(v_slot->'days', '[1,2,3,4,5,6,7]', 7)
      OR NOT coalesce((v_slot->>'start') ~ v_time_pattern, false)
      OR NOT coalesce((v_slot->>'end') ~ v_time_pattern, false)
      OR (v_slot->>'start') = (v_slot->>'end')
    THEN RAISE EXCEPTION 'Enter valid Finder listing details' USING ERRCODE = '22023'; END IF;
  END LOOP;

  SELECT string_agg(initcap(replace(value, '_', ' ')), ', ' ORDER BY ordinality)
    INTO v_roles_summary
    FROM jsonb_array_elements_text(p_details->'roles') WITH ORDINALITY;
  SELECT string_agg(upper(value), ', ' ORDER BY ordinality)
    INTO v_language_summary
    FROM jsonb_array_elements_text(p_details->'languages') WITH ORDINALITY;
  SELECT string_agg(format('%s %s–%s', days.weekdays, slot.value->>'start', slot.value->>'end'),
    '; ' ORDER BY slot.ordinality)
    INTO v_schedule_summary
    FROM jsonb_array_elements(p_details->'play_times') WITH ORDINALITY AS slot
    CROSS JOIN LATERAL (
      SELECT string_agg(v_days[day.value::INTEGER], ', ' ORDER BY day.value::INTEGER) AS weekdays
      FROM jsonb_array_elements(slot.value->'days') AS day
    ) AS days;

  RETURN public.write_party_finder_listing(
    p_group_id, p_title, left(v_roles_summary, 120), left(v_other, 100),
    left(coalesce(v_schedule_summary || ' (' || v_time_zone || ')', 'Flexible'), 140),
    initcap(replace(p_details->>'region', '_', ' ')), left(v_language_summary, 40), '',
    p_details || jsonb_build_object('other', v_other, 'time_zone', v_time_zone)
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.party_finder_listing_fields(public.party_finder_listings),
  public.write_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB),
  public.party_finder_valid_choices(JSONB, JSONB, INTEGER),
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.publish_party_finder_listing_details(UUID, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.publish_party_finder_listing_details(UUID, TEXT, JSONB)
  TO authenticated;
