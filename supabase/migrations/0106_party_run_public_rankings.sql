-- Operators open exact cohorts after reviewing the pilot evidence. An empty
-- table keeps the feature closed without changing private weekly scoring.
CREATE TABLE public.party_run_public_ranking_boards (
  week_start DATE NOT NULL CHECK (isfinite(week_start) AND extract(isodow FROM week_start) = 1),
  league TEXT NOT NULL CHECK (league = btrim(league) AND char_length(league) BETWEEN 1 AND 200),
  map_tier INTEGER NOT NULL CHECK (map_tier BETWEEN 1 AND 17),
  party_size INTEGER NOT NULL CHECK (party_size BETWEEN 2 AND 6),
  activity TEXT NOT NULL CHECK (
    activity = btrim(activity) AND char_length(activity) BETWEEN 1 AND 80 AND activity !~ '[[:cntrl:]]'
  )
);

CREATE UNIQUE INDEX party_run_public_ranking_board_key
  ON public.party_run_public_ranking_boards (league, week_start, map_tier, party_size, lower(activity));

CREATE TABLE public.party_run_public_ranking_entries (
  group_id UUID NOT NULL REFERENCES public.party_run_weekly_groups(group_id) ON DELETE CASCADE,
  league TEXT NOT NULL,
  week_start DATE NOT NULL CHECK (isfinite(week_start) AND extract(isodow FROM week_start) = 1),
  public_alias TEXT NOT NULL CHECK (
    public_alias = btrim(public_alias) AND char_length(public_alias) BETWEEN 2 AND 40 AND public_alias !~ '[[:cntrl:]]'
  ),
  PRIMARY KEY (group_id, league, week_start)
);

CREATE UNIQUE INDEX party_run_public_ranking_alias_key
  ON public.party_run_public_ranking_entries (league, week_start, lower(public_alias));

ALTER TABLE public.party_run_public_ranking_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_run_public_ranking_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_run_public_ranking_boards, public.party_run_public_ranking_entries
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.party_run_public_ranking_boards TO service_role;

CREATE FUNCTION public.list_party_run_ranking_boards()
RETURNS TABLE (week_start DATE, league TEXT, map_tier INTEGER, party_size INTEGER, activity TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b.week_start, b.league, b.map_tier, b.party_size, b.activity
  FROM public.party_run_public_ranking_boards b
  WHERE b.league = ANY(public.party_finder_public_league_names())
  ORDER BY b.week_start DESC, b.league, b.map_tier DESC, b.party_size, b.activity;
$$;

CREATE FUNCTION public.get_party_run_ranking_entry(p_group_id UUID, p_week_start DATE)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'can_publish', coalesce((
      SELECT public.is_group_admin(g.id)
        AND EXISTS (SELECT 1 FROM public.party_run_weekly_groups pilot WHERE pilot.group_id = g.id)
        AND EXISTS (
          SELECT 1 FROM public.list_party_run_ranking_boards() b
          WHERE b.league = g.league AND b.week_start = p_week_start
        )
      FROM public.groups g WHERE g.id = p_group_id AND public.party_run_pilot_enabled(g.id)
    ), false),
    'public_alias', (
      SELECT e.public_alias
      FROM public.party_run_public_ranking_entries e
      JOIN public.groups g ON g.id = e.group_id AND g.league = e.league
      WHERE g.id = p_group_id AND e.week_start = p_week_start AND public.party_run_pilot_enabled(g.id)
    ),
    'available_weeks', (
      SELECT coalesce(jsonb_agg(weeks.week_start ORDER BY weeks.week_start DESC), '[]'::jsonb)
      FROM public.groups g
      CROSS JOIN LATERAL (
        SELECT b.week_start FROM public.list_party_run_ranking_boards() b WHERE b.league = g.league
        UNION
        SELECT e.week_start FROM public.party_run_public_ranking_entries e
        WHERE e.group_id = g.id AND e.league = g.league
      ) weeks
      WHERE g.id = p_group_id AND public.party_run_pilot_enabled(g.id) AND public.is_group_admin(g.id)
    )
  );
$$;

CREATE FUNCTION public.set_party_run_ranking_entry(p_group_id UUID, p_week_start DATE, p_public_alias TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_league TEXT;
  v_alias TEXT := btrim(p_public_alias);
BEGIN
  SELECT g.league INTO v_league FROM public.groups g
  WHERE g.id = p_group_id AND public.party_run_pilot_enabled(g.id) AND public.is_group_admin(g.id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a workspace admin can change its public ranking entry' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
    WHERE group_id = p_group_id AND user_id = auth.uid() AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a workspace admin can change its public ranking entry' USING ERRCODE = '42501';
  END IF;
  IF p_week_start IS NULL OR NOT isfinite(p_week_start) OR extract(isodow FROM p_week_start) <> 1 THEN
    RAISE EXCEPTION 'Choose a Monday for the UTC week' USING ERRCODE = '22023';
  END IF;

  IF p_public_alias IS NULL THEN
    DELETE FROM public.party_run_public_ranking_entries
    WHERE group_id = p_group_id AND week_start = p_week_start;
    RETURN;
  END IF;
  IF char_length(v_alias) NOT BETWEEN 2 AND 40 OR v_alias ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Enter a public alias of 2 to 40 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_run_weekly_groups WHERE group_id = p_group_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.list_party_run_ranking_boards() b
      WHERE b.league = v_league AND b.week_start = p_week_start
    ) THEN
    RAISE EXCEPTION 'Public rankings are unavailable for this workspace and week' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public.party_run_public_ranking_entries (group_id, league, week_start, public_alias)
  VALUES (p_group_id, v_league, p_week_start, v_alias)
  ON CONFLICT (group_id, league, week_start) DO UPDATE SET public_alias = EXCLUDED.public_alias;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'That public alias is already in use for this league and week' USING ERRCODE = '23505';
END;
$$;

CREATE FUNCTION public.list_party_run_public_rankings(
  p_league TEXT, p_week_start DATE, p_map_tier INTEGER, p_party_size INTEGER, p_activity TEXT
)
RETURNS TABLE (public_alias TEXT, rank BIGINT, maps BIGINT, sessions BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH board AS MATERIALIZED (
    SELECT b.* FROM public.list_party_run_ranking_boards() b
    WHERE b.league = p_league AND b.week_start = p_week_start
      AND b.map_tier = p_map_tier AND b.party_size = p_party_size AND lower(b.activity) = lower(btrim(p_activity))
  ), totals AS (
    SELECT e.public_alias, sum(a.map_count) AS maps, count(*) AS sessions
    FROM board b
    JOIN public.party_run_public_ranking_entries e ON e.league = b.league AND e.week_start = b.week_start
    JOIN public.groups g ON g.id = e.group_id AND g.league = b.league AND g.game = 'poe1' AND g.deleted_at IS NULL
    JOIN public.party_run_sessions s ON s.group_id = e.group_id AND s.league = b.league AND s.game = 'poe1'
      AND s.started_at >= (b.week_start::timestamp AT TIME ZONE 'UTC')
      AND s.started_at < ((b.week_start + 7)::timestamp AT TIME ZONE 'UTC')
      AND s.status = 'completed' AND s.review_summary->>'source' = 'client_log'
    JOIN public.party_run_pilot_assessments a ON a.session_id = s.id
      AND a.map_tier = b.map_tier AND a.party_size = b.party_size AND lower(a.activity) = lower(b.activity)
      AND a.map_count IS NOT NULL AND NOT a.score_withdrawn
    JOIN public.group_members recorder ON recorder.id = a.submitted_membership_id
      AND recorder.group_id = g.id AND recorder.user_id = s.recorder_id
    JOIN public.group_members teammate ON teammate.id = a.confirmed_membership_id
      AND teammate.group_id = g.id AND teammate.user_id <> recorder.user_id
    GROUP BY e.group_id, e.public_alias
  )
  SELECT t.public_alias, rank() OVER (ORDER BY t.maps DESC), t.maps, t.sessions
  FROM totals t
  ORDER BY t.maps DESC, t.public_alias;
$$;

REVOKE ALL ON FUNCTION public.list_party_run_ranking_boards(),
  public.get_party_run_ranking_entry(UUID, DATE), public.set_party_run_ranking_entry(UUID, DATE, TEXT),
  public.list_party_run_public_rankings(TEXT, DATE, INTEGER, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_party_run_ranking_boards(),
  public.list_party_run_public_rankings(TEXT, DATE, INTEGER, INTEGER, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_party_run_ranking_entry(UUID, DATE),
  public.set_party_run_ranking_entry(UUID, DATE, TEXT) TO authenticated;
