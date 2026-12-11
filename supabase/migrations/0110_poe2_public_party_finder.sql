-- Historical listings and the existing verification row are all PoE1.
ALTER TABLE public.party_finder_listings
  ADD COLUMN game TEXT NOT NULL DEFAULT 'poe1' CHECK (game IN ('poe1', 'poe2'));

DROP INDEX public.party_finder_listing_league_board_idx;
CREATE INDEX party_finder_listing_game_league_board_idx
  ON public.party_finder_listings (game, league, created_at DESC, id)
  WHERE closed_at IS NULL AND moderated_at IS NULL;

ALTER TABLE public.party_finder_public_leagues
  ADD COLUMN game TEXT NOT NULL DEFAULT 'poe1' CHECK (game IN ('poe1', 'poe2')),
  DROP COLUMN singleton,
  ADD PRIMARY KEY (game);

CREATE FUNCTION public.sync_party_finder_public_leagues(
  p_game TEXT, p_leagues TEXT[], p_verified_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.party_finder_public_leagues (game, leagues, verified_at)
  VALUES (p_game, p_leagues, p_verified_at)
  ON CONFLICT (game) DO UPDATE
  SET leagues = excluded.leagues, verified_at = excluded.verified_at
  WHERE public.party_finder_public_leagues.verified_at <= excluded.verified_at;
$$;

CREATE OR REPLACE FUNCTION public.sync_party_finder_public_leagues(
  p_leagues TEXT[], p_verified_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.sync_party_finder_public_leagues('poe1', p_leagues, p_verified_at);
$$;

CREATE FUNCTION public.party_finder_public_league_names(p_game TEXT)
RETURNS TEXT[] LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((
    SELECT leagues FROM public.party_finder_public_leagues
    WHERE game = p_game AND verified_at > statement_timestamp() - INTERVAL '30 minutes'
  ), ARRAY[]::TEXT[]);
$$;

-- This signature is also used by the PoE1 rankings and strategy popularity.
CREATE OR REPLACE FUNCTION public.party_finder_public_league_names()
RETURNS TEXT[] LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_public_league_names('poe1');
$$;

CREATE FUNCTION public.get_party_finder_league_directory(p_game TEXT, p_user_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'public_leagues', public.party_finder_public_league_names(p_game),
    'account_leagues', coalesce((
      SELECT verified.leagues FROM public.party_finder_account_leagues verified
      JOIN public.users u ON u.id = verified.user_id AND u.poe_account_sub IS NOT NULL
      WHERE p_game = 'poe1' AND verified.user_id = p_user_id
        AND verified.verified_at > statement_timestamp() - INTERVAL '5 minutes'
    ), ARRAY[]::TEXT[]),
    'public_fresh', EXISTS (
      SELECT 1 FROM public.party_finder_public_leagues
      WHERE game = p_game AND verified_at > statement_timestamp() - INTERVAL '25 minutes'
    ),
    'account_fresh', EXISTS (
      SELECT 1 FROM public.party_finder_account_leagues verified
      JOIN public.users u ON u.id = verified.user_id AND u.poe_account_sub IS NOT NULL
      WHERE p_game = 'poe1' AND verified.user_id = p_user_id
        AND verified.verified_at > statement_timestamp() - INTERVAL '4 minutes'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.get_party_finder_league_directory(p_user_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.get_party_finder_league_directory('poe1', p_user_id);
$$;

CREATE FUNCTION public.party_finder_eligible_group(p_group_id UUID, p_game TEXT, p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (CASE WHEN p_game = 'poe1' THEN public.party_finder_can_access_league(p_league)
      ELSE coalesce(p_league = ANY(public.party_finder_public_league_names(p_game)), false) END)
    AND EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = p_group_id AND g.game = p_game AND g.league = p_league AND g.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.party_finder_suspended_groups suspended WHERE suspended.group_id = g.id)
    );
$$;

CREATE OR REPLACE FUNCTION public.party_finder_eligible_group(p_group_id UUID, p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_eligible_group(p_group_id, 'poe1', p_league);
$$;

CREATE OR REPLACE FUNCTION public.party_finder_listing_fields(p_listing public.party_finder_listings)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', p_listing.id, 'game', p_listing.game, 'league', p_listing.league,
    'is_private', NOT (p_listing.league = ANY(public.party_finder_public_league_names(p_listing.game))),
    'title', p_listing.title, 'roles', p_listing.roles, 'activity', p_listing.activity,
    'schedule', p_listing.schedule, 'gateway', p_listing.gateway, 'language', p_listing.language,
    'loot_split', p_listing.loot_split, 'details', p_listing.details, 'expires_at', p_listing.expires_at
  );
$$;

CREATE FUNCTION public.list_party_finder_listings(p_game TEXT, p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(public.party_finder_listing_fields(l) ORDER BY l.created_at DESC, l.id), '[]'::jsonb)
  FROM public.party_finder_listings l
  WHERE l.game = p_game
    AND (l.league = p_league OR (p_league IS NULL AND l.league = ANY(public.party_finder_public_league_names(p_game))))
    AND l.closed_at IS NULL AND l.moderated_at IS NULL AND l.expires_at > statement_timestamp()
    AND public.party_finder_eligible_group(l.group_id, l.game, l.league);
$$;

CREATE OR REPLACE FUNCTION public.list_party_finder_listings()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.list_party_finder_listings('poe1', NULL);
$$;

CREATE OR REPLACE FUNCTION public.list_party_finder_listings(p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p_league IS NOT NULL THEN public.list_party_finder_listings('poe1', p_league) ELSE '[]'::jsonb END;
$$;

CREATE OR REPLACE FUNCTION public.get_party_finder_listing(p_listing_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_listing_fields(l) ||
    CASE WHEN (SELECT auth.uid()) IS NOT NULL
      THEN jsonb_build_object('viewer_is_party_member', public.is_group_member(l.group_id))
      ELSE '{}'::jsonb
    END
  FROM public.party_finder_listings l
  WHERE l.id = p_listing_id AND l.closed_at IS NULL AND l.moderated_at IS NULL
    AND l.expires_at > statement_timestamp()
    AND public.party_finder_eligible_group(l.group_id, l.game, l.league);
$$;

CREATE FUNCTION public.my_party_finder_groups(p_game TEXT, p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'name', g.name, 'game', g.game, 'league', g.league,
    'is_private', NOT (g.league = ANY(public.party_finder_public_league_names(g.game))),
    'listing', CASE WHEN l.id IS NOT NULL THEN public.party_finder_listing_fields(l) END,
    'listing_id', l.id,
    'listing_open', coalesce(l.closed_at IS NULL AND l.expires_at > statement_timestamp(), false)
  ) ORDER BY g.name, g.id), '[]'::jsonb)
  FROM public.groups g
  JOIN public.group_members gm ON gm.group_id = g.id AND gm.user_id = auth.uid() AND gm.role = 'admin'
  JOIN public.users u ON u.id = gm.user_id AND u.poe_account_sub IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT * FROM public.party_finder_listings
    WHERE group_id = g.id AND game = g.game AND league = g.league AND moderated_at IS NULL
    ORDER BY created_at DESC, id LIMIT 1
  ) l ON true
  WHERE g.game = p_game AND public.party_finder_eligible_group(g.id, g.game, g.league)
    AND (g.league = p_league OR (p_league IS NULL AND g.league = ANY(public.party_finder_public_league_names(g.game))));
$$;

CREATE OR REPLACE FUNCTION public.my_party_finder_groups(p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.my_party_finder_groups('poe1', p_league);
$$;

CREATE FUNCTION public.my_party_finder_applications(p_game TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(item.payload ORDER BY item.created_at DESC, item.id), '[]'::jsonb)
  FROM (
    SELECT a.id, a.created_at, jsonb_build_object(
      'id', a.id, 'listing_id', l.id, 'game', l.game, 'league', l.league,
      'is_private', NOT (l.league = ANY(public.party_finder_public_league_names(l.game))),
      'title', l.title, 'note', a.note,
      'status', CASE
        WHEN a.status = 'pending' AND (l.closed_at IS NOT NULL OR l.expires_at <= statement_timestamp()) THEN 'closed'
        ELSE a.status
      END,
      'is_applicant', a.applicant_id = auth.uid(), 'trial_played', a.trial_played,
      'played_again', a.played_again,
      'contact_name', CASE
        WHEN a.status <> 'accepted' OR NOT EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = l.group_id AND gm.user_id = organizer.id AND gm.role = 'admin'
        ) THEN NULL
        WHEN a.applicant_id = auth.uid() THEN organizer.poe_account_name
        WHEN a.organizer_id = auth.uid() THEN applicant.poe_account_name
      END
    ) AS payload
    FROM public.party_finder_applications a
    JOIN public.party_finder_listings l ON l.id = a.listing_id
    JOIN public.users applicant ON applicant.id = a.applicant_id AND applicant.poe_account_sub IS NOT NULL
    LEFT JOIN public.users organizer ON organizer.id = a.organizer_id AND organizer.poe_account_sub IS NOT NULL
    WHERE l.game = p_game AND (a.applicant_id = auth.uid() OR public.is_group_admin(l.group_id))
      AND l.moderated_at IS NULL
      AND public.party_finder_eligible_group(l.group_id, l.game, l.league)
    ORDER BY a.created_at DESC, a.id LIMIT 100
  ) item;
$$;

CREATE OR REPLACE FUNCTION public.my_party_finder_applications()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.my_party_finder_applications('poe1');
$$;

CREATE OR REPLACE FUNCTION public.write_party_finder_listing(
  p_group_id UUID, p_title TEXT, p_roles TEXT, p_activity TEXT, p_schedule TEXT,
  p_gateway TEXT, p_language TEXT, p_loot_split TEXT, p_details JSONB
)
RETURNS UUID LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_workspace RECORD;
  v_title TEXT := NULLIF(regexp_replace(p_title, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_listing public.party_finder_listings;
BEGIN
  SELECT game, league INTO v_workspace FROM public.groups WHERE id = p_group_id FOR UPDATE;
  IF NOT public.is_group_admin(p_group_id)
    OR NOT public.party_finder_eligible_group(p_group_id, v_workspace.game, v_workspace.league)
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'This party cannot publish a Finder listing' USING ERRCODE = '42501'; END IF;

  IF v_workspace.game = 'poe2' AND NOT public.party_finder_valid_choices(
    p_details->'roles', '["carry","mapper","bosser","debuff_support","trader","flexible"]', 8
  ) THEN RAISE EXCEPTION 'Choose valid Path of Exile 2 roles' USING ERRCODE = '22023'; END IF;

  p_roles := btrim(p_roles);
  p_activity := btrim(p_activity);
  p_schedule := btrim(p_schedule);
  p_gateway := btrim(p_gateway);
  p_language := btrim(p_language);
  p_loot_split := btrim(p_loot_split);

  SELECT * INTO v_listing FROM public.party_finder_listings
    WHERE group_id = p_group_id AND closed_at IS NULL FOR UPDATE;

  IF p_details IS NULL AND v_listing.details IS NOT NULL
    AND v_listing.game = v_workspace.game AND v_listing.league = v_workspace.league THEN
    IF ROW(p_roles, p_activity, p_schedule, p_gateway, p_language, p_loot_split)
      IS DISTINCT FROM ROW(v_listing.roles, v_listing.activity, v_listing.schedule,
        v_listing.gateway, v_listing.language, v_listing.loot_split)
    THEN RAISE EXCEPTION 'Refresh Finder to edit this listing' USING ERRCODE = '22023'; END IF;
    p_details := v_listing.details;
  END IF;

  IF v_listing.id IS NOT NULL AND v_listing.moderated_at IS NULL
    AND v_listing.game = v_workspace.game AND v_listing.league = v_workspace.league
    AND v_listing.expires_at > statement_timestamp() THEN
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
      group_id, game, league, title, roles, activity, schedule, gateway, language, loot_split, details, expires_at
    ) VALUES (
      p_group_id, v_workspace.game, v_workspace.league, v_title, p_roles, p_activity, p_schedule, p_gateway,
      p_language, p_loot_split, p_details, statement_timestamp() + INTERVAL '7 days'
    ) RETURNING id INTO v_listing.id;
  END IF;
  RETURN v_listing.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_to_party_finder_listing(p_listing_id UUID, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_listing public.party_finder_listings;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_actor AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'Connect a verified PoE account first' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('party-finder:' || v_actor::text, 0));
  SELECT * INTO v_listing FROM public.party_finder_listings WHERE id = p_listing_id FOR UPDATE;
  IF v_listing.id IS NULL OR v_listing.closed_at IS NOT NULL OR v_listing.moderated_at IS NOT NULL
    OR v_listing.expires_at <= statement_timestamp()
    OR NOT public.party_finder_eligible_group(v_listing.group_id, v_listing.game, v_listing.league)
    OR public.is_group_member(v_listing.group_id)
  THEN RAISE EXCEPTION 'This listing is unavailable for applications' USING ERRCODE = '42501'; END IF;

  IF EXISTS (SELECT 1 FROM public.party_finder_applications WHERE listing_id = p_listing_id AND applicant_id = v_actor)
  THEN RETURN; END IF;

  IF (SELECT count(*) FROM public.party_finder_applications
    WHERE applicant_id = v_actor AND created_at > statement_timestamp() - INTERVAL '1 day') >= 10
  THEN RAISE EXCEPTION 'You have reached the daily application limit'; END IF;

  INSERT INTO public.party_finder_applications (listing_id, applicant_id, note)
    VALUES (p_listing_id, v_actor, btrim(p_note));
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_party_finder_application(p_application_id UUID, p_action TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_listing public.party_finder_listings;
  v_application public.party_finder_applications;
BEGIN
  SELECT l.* INTO v_listing FROM public.party_finder_listings l
    JOIN public.party_finder_applications a ON a.listing_id = l.id
    WHERE a.id = p_application_id FOR UPDATE OF l;
  SELECT * INTO v_application FROM public.party_finder_applications WHERE id = p_application_id FOR UPDATE;

  IF v_application.id IS NULL OR v_listing.moderated_at IS NOT NULL
    OR NOT public.party_finder_eligible_group(v_listing.group_id, v_listing.game, v_listing.league)
  THEN RAISE EXCEPTION 'Application unavailable' USING ERRCODE = '42501'; END IF;

  IF p_action = 'withdraw' AND v_application.applicant_id = auth.uid()
    AND v_application.status IN ('pending', 'accepted') THEN
    UPDATE public.party_finder_applications SET status = 'withdrawn', decided_at = statement_timestamp()
      WHERE id = p_application_id;
    RETURN;
  END IF;

  IF NOT public.is_group_admin(v_listing.group_id)
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'Application unavailable' USING ERRCODE = '42501'; END IF;

  IF p_action IN ('accepted', 'declined') AND v_application.status = 'pending'
    AND v_listing.closed_at IS NULL AND v_listing.expires_at > statement_timestamp() THEN
    UPDATE public.party_finder_applications SET status = p_action, organizer_id = auth.uid(),
      decided_at = statement_timestamp() WHERE id = p_application_id;
  ELSIF p_action = 'trial_played' AND v_application.status = 'accepted' THEN
    UPDATE public.party_finder_applications SET trial_played = true WHERE id = p_application_id;
  ELSIF p_action = 'played_again' AND v_application.status = 'accepted' AND v_application.trial_played THEN
    UPDATE public.party_finder_applications SET played_again = true WHERE id = p_application_id;
  ELSE
    RAISE EXCEPTION 'This action is unavailable for the application';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.party_finder_discord_eligible_listing(p_listing_id UUID, p_actor_id UUID)
RETURNS public.party_finder_listings LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.*
  FROM public.party_finder_listings l
  JOIN public.group_members m ON m.group_id = l.group_id AND m.user_id = p_actor_id AND m.role = 'admin'
  JOIN public.users u ON u.id = m.user_id AND u.poe_account_sub IS NOT NULL
  WHERE l.id = p_listing_id AND l.game = 'poe1' AND l.closed_at IS NULL AND l.moderated_at IS NULL
    AND l.expires_at > statement_timestamp()
    AND l.league = ANY(public.party_finder_public_league_names())
    AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

REVOKE ALL ON FUNCTION
  public.sync_party_finder_public_leagues(TEXT, TEXT[], TIMESTAMPTZ),
  public.get_party_finder_league_directory(TEXT, UUID),
  public.party_finder_public_league_names(TEXT),
  public.party_finder_eligible_group(UUID, TEXT, TEXT),
  public.list_party_finder_listings(TEXT, TEXT),
  public.my_party_finder_groups(TEXT, TEXT),
  public.my_party_finder_applications(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.sync_party_finder_public_leagues(TEXT, TEXT[], TIMESTAMPTZ),
  public.get_party_finder_league_directory(TEXT, UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.list_party_finder_listings(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_party_finder_groups(TEXT, TEXT), public.my_party_finder_applications(TEXT)
  TO authenticated;
