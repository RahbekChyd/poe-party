-- League visibility is established from the provider's public league catalog
-- and per-account league access, refreshed only by the server.
CREATE TABLE public.party_finder_public_leagues (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  leagues TEXT[] NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE public.party_finder_account_leagues (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  leagues TEXT[] NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.party_finder_public_leagues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_account_leagues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_finder_public_leagues, public.party_finder_account_leagues
  FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX party_finder_listing_league_board_idx
  ON public.party_finder_listings (league, created_at DESC, id)
  WHERE closed_at IS NULL AND moderated_at IS NULL;

CREATE FUNCTION public.sync_party_finder_public_leagues(
  p_leagues TEXT[], p_verified_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.party_finder_public_leagues (singleton, leagues, verified_at)
  VALUES (true, p_leagues, p_verified_at)
  ON CONFLICT (singleton) DO UPDATE
  SET leagues = excluded.leagues, verified_at = excluded.verified_at
  WHERE public.party_finder_public_leagues.verified_at <= excluded.verified_at;
$$;

CREATE FUNCTION public.sync_party_finder_account_leagues(
  p_user_id UUID, p_leagues TEXT[], p_verified_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.party_finder_account_leagues (user_id, leagues, verified_at)
  SELECT id, p_leagues, p_verified_at FROM public.users
  WHERE id = p_user_id AND poe_account_sub IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE
  SET leagues = excluded.leagues, verified_at = excluded.verified_at
  WHERE public.party_finder_account_leagues.verified_at <= excluded.verified_at;
$$;

CREATE FUNCTION public.party_finder_public_league_names()
RETURNS TEXT[] LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((
    SELECT leagues FROM public.party_finder_public_leagues
    WHERE verified_at > statement_timestamp() - INTERVAL '30 minutes'
  ), ARRAY[]::TEXT[]);
$$;

CREATE FUNCTION public.get_party_finder_league_directory(p_user_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'public_leagues', public.party_finder_public_league_names(),
    'account_leagues', coalesce((
      SELECT verified.leagues FROM public.party_finder_account_leagues verified
      JOIN public.users u ON u.id = verified.user_id AND u.poe_account_sub IS NOT NULL
      WHERE verified.user_id = p_user_id
        AND verified.verified_at > statement_timestamp() - INTERVAL '5 minutes'
    ), ARRAY[]::TEXT[]),
    'public_fresh', EXISTS (
      SELECT 1 FROM public.party_finder_public_leagues
      WHERE verified_at > statement_timestamp() - INTERVAL '25 minutes'
    ),
    'account_fresh', EXISTS (
      SELECT 1 FROM public.party_finder_account_leagues verified
      JOIN public.users u ON u.id = verified.user_id AND u.poe_account_sub IS NOT NULL
      WHERE verified.user_id = p_user_id
        AND verified.verified_at > statement_timestamp() - INTERVAL '4 minutes'
    )
  );
$$;

CREATE FUNCTION public.party_finder_can_access_league(p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(p_league = ANY(public.party_finder_public_league_names()), false)
    OR EXISTS (
      SELECT 1 FROM public.party_finder_account_leagues verified
      JOIN public.users u ON u.id = verified.user_id AND u.poe_account_sub IS NOT NULL
      WHERE verified.user_id = (SELECT auth.uid())
        AND verified.verified_at > statement_timestamp() - INTERVAL '5 minutes'
        AND p_league = ANY(verified.leagues)
    );
$$;

CREATE OR REPLACE FUNCTION public.party_finder_eligible_group(p_group_id UUID, p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_can_access_league(p_league) AND EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = p_group_id AND g.game = 'poe1' AND g.league = p_league AND g.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.party_finder_suspended_groups suspended WHERE suspended.group_id = g.id)
  );
$$;

-- The previous browser contract remains public-only during rollout.
CREATE OR REPLACE FUNCTION public.get_party_finder_league()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((
    SELECT league FROM public.party_finder_pilot
    WHERE league = ANY(public.party_finder_public_league_names())
  ), (public.party_finder_public_league_names())[1]);
$$;

CREATE OR REPLACE FUNCTION public.party_finder_listing_fields(p_listing public.party_finder_listings)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', p_listing.id, 'game', 'poe1', 'league', p_listing.league,
    'is_private', NOT (p_listing.league = ANY(public.party_finder_public_league_names())),
    'title', p_listing.title, 'roles', p_listing.roles, 'activity', p_listing.activity,
    'schedule', p_listing.schedule, 'gateway', p_listing.gateway, 'language', p_listing.language,
    'loot_split', p_listing.loot_split, 'expires_at', p_listing.expires_at
  );
$$;

CREATE OR REPLACE FUNCTION public.list_party_finder_listings()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(public.party_finder_listing_fields(l) ORDER BY l.created_at DESC, l.id), '[]'::jsonb)
  FROM public.party_finder_listings l
  WHERE l.league = ANY(public.party_finder_public_league_names())
    AND l.closed_at IS NULL AND l.moderated_at IS NULL AND l.expires_at > statement_timestamp()
    AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

CREATE FUNCTION public.list_party_finder_listings(p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(public.party_finder_listing_fields(l) ORDER BY l.created_at DESC, l.id), '[]'::jsonb)
  FROM public.party_finder_listings l
  WHERE l.league = p_league
    AND l.closed_at IS NULL AND l.moderated_at IS NULL AND l.expires_at > statement_timestamp()
    AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

CREATE FUNCTION public.my_party_finder_groups(p_league TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'name', g.name, 'league', g.league,
    'is_private', NOT (g.league = ANY(public.party_finder_public_league_names())),
    'listing', CASE WHEN l.id IS NOT NULL THEN public.party_finder_listing_fields(l) END,
    'listing_id', l.id,
    'listing_open', coalesce(l.closed_at IS NULL AND l.expires_at > statement_timestamp(), false)
  ) ORDER BY g.name, g.id), '[]'::jsonb)
  FROM public.groups g
  JOIN public.group_members gm ON gm.group_id = g.id AND gm.user_id = auth.uid() AND gm.role = 'admin'
  JOIN public.users u ON u.id = gm.user_id AND u.poe_account_sub IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT * FROM public.party_finder_listings
    WHERE group_id = g.id AND league = g.league AND moderated_at IS NULL
    ORDER BY created_at DESC, id LIMIT 1
  ) l ON true
  WHERE public.party_finder_eligible_group(g.id, g.league)
    AND (
      g.league = p_league
      OR (p_league IS NULL AND g.league = ANY(public.party_finder_public_league_names()))
    );
$$;

CREATE OR REPLACE FUNCTION public.my_party_finder_groups()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.my_party_finder_groups(NULL::TEXT);
$$;

CREATE OR REPLACE FUNCTION public.my_party_finder_applications()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(item.payload ORDER BY item.created_at DESC, item.id), '[]'::jsonb)
  FROM (
    SELECT a.id, a.created_at, jsonb_build_object(
      'id', a.id, 'listing_id', l.id, 'league', l.league,
      'is_private', NOT (l.league = ANY(public.party_finder_public_league_names())),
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
    WHERE (a.applicant_id = auth.uid() OR public.is_group_admin(l.group_id))
      AND l.moderated_at IS NULL
      AND public.party_finder_eligible_group(l.group_id, l.league)
    ORDER BY a.created_at DESC, a.id LIMIT 100
  ) item;
$$;

REVOKE ALL ON FUNCTION
  public.sync_party_finder_public_leagues(TEXT[], TIMESTAMPTZ),
  public.sync_party_finder_account_leagues(UUID, TEXT[], TIMESTAMPTZ),
  public.get_party_finder_league_directory(UUID),
  public.party_finder_public_league_names(),
  public.party_finder_can_access_league(TEXT),
  public.party_finder_eligible_group(UUID, TEXT),
  public.party_finder_listing_fields(public.party_finder_listings),
  public.get_party_finder_league(),
  public.list_party_finder_listings(),
  public.list_party_finder_listings(TEXT),
  public.my_party_finder_groups(),
  public.my_party_finder_groups(TEXT),
  public.my_party_finder_applications()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.sync_party_finder_public_leagues(TEXT[], TIMESTAMPTZ),
  public.sync_party_finder_account_leagues(UUID, TEXT[], TIMESTAMPTZ),
  public.get_party_finder_league_directory(UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION
  public.get_party_finder_league(),
  public.list_party_finder_listings(),
  public.list_party_finder_listings(TEXT)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.my_party_finder_groups(),
  public.my_party_finder_groups(TEXT),
  public.my_party_finder_applications()
  TO authenticated;
