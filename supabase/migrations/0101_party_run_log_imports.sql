CREATE TABLE public.party_run_contributions (
  session_id UUID NOT NULL REFERENCES public.party_run_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  summary JSONB NOT NULL,
  PRIMARY KEY (session_id, user_id)
);

CREATE INDEX party_run_contributions_user_idx ON public.party_run_contributions (user_id);
ALTER TABLE public.party_run_contributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_run_contributions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.validate_party_run_log_import(
  p_summary JSONB, p_started_at TIMESTAMPTZ, p_finished_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_summary->>'source' IS DISTINCT FROM 'client_log' THEN
    RAISE EXCEPTION 'A client log recap is required' USING ERRCODE = '22023';
  END IF;

  PERFORM public.validate_party_run_review(p_summary, p_started_at, p_finished_at);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_summary->'maps') AS maps(map)
    WHERE map->>'area' !~ '^MapWorlds[A-Za-z0-9_]{1,80}$'
  ) THEN
    RAISE EXCEPTION 'Invalid map area in client log recap' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE FUNCTION public.import_party_run_session(
  p_group_id UUID, p_session_id UUID, p_started_at TIMESTAMPTZ, p_finished_at TIMESTAMPTZ, p_summary JSONB
)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_group public.groups;
  v_session public.party_run_sessions;
BEGIN
  IF NOT public.party_run_pilot_enabled(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  -- Match the lock order of the timed run workflow, then keep the role current until commit.
  SELECT * INTO v_group FROM public.groups
  WHERE id = p_group_id AND game = 'poe1' AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
  WHERE group_id = p_group_id AND user_id = v_actor AND role IN ('admin', 'editor') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NULL OR p_started_at IS NULL OR p_finished_at IS NULL
     OR NOT isfinite(p_started_at) OR NOT isfinite(p_finished_at)
     OR p_finished_at <= p_started_at OR p_finished_at > clock_timestamp() THEN
    RAISE EXCEPTION 'Choose a completed log window of up to 24 hours' USING ERRCODE = '22023';
  END IF;
  IF p_finished_at - p_started_at > INTERVAL '24 hours' THEN
    RAISE EXCEPTION 'Choose a completed log window of up to 24 hours' USING ERRCODE = '22023';
  END IF;

  PERFORM public.validate_party_run_log_import(p_summary, p_started_at, p_finished_at);

  SELECT * INTO v_session FROM public.party_run_sessions WHERE id = p_session_id AND group_id = p_group_id;
  IF FOUND THEN
    IF v_session.recorder_id <> v_actor OR v_session.status <> 'completed'
       OR v_session.started_at <> p_started_at OR v_session.finished_at <> p_finished_at
       OR v_session.review_summary IS DISTINCT FROM p_summary THEN
      RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
    END IF;
    RETURN v_session;
  END IF;

  -- Reopening the same file should find the saved recap even after a page refresh.
  SELECT * INTO v_session FROM public.party_run_sessions
  WHERE group_id = p_group_id AND recorder_id = v_actor AND status = 'completed'
    AND started_at = p_started_at AND finished_at = p_finished_at AND review_summary = p_summary
  ORDER BY id LIMIT 1;
  IF FOUND THEN
    RETURN v_session;
  END IF;

  INSERT INTO public.party_run_sessions (
    id, group_id, game, league, recorder_id, participant_ids,
    started_at, finished_at, status, review_summary, reviewed_at
  ) VALUES (
    p_session_id, p_group_id, v_group.game, v_group.league, v_actor, ARRAY[v_actor],
    p_started_at, p_finished_at, 'completed', p_summary, clock_timestamp()
  ) ON CONFLICT (id) DO NOTHING RETURNING * INTO v_session;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.save_party_run_contribution(p_session_id UUID, p_summary JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_group_id UUID;
  v_session public.party_run_sessions;
BEGIN
  SELECT group_id INTO v_group_id FROM public.party_run_sessions
  WHERE id = p_session_id AND public.party_run_pilot_enabled(group_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.groups
  WHERE id = v_group_id AND game = 'poe1' AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members WHERE group_id = v_group_id AND user_id = v_actor FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.status <> 'completed' OR v_session.review_summary->>'source' IS DISTINCT FROM 'client_log' THEN
    RAISE EXCEPTION 'This run does not have a saved client log recap' USING ERRCODE = '55000';
  END IF;
  IF v_actor = v_session.recorder_id THEN
    RAISE EXCEPTION 'The recorder already has a log in this run' USING ERRCODE = '22023';
  END IF;

  PERFORM public.validate_party_run_log_import(p_summary, v_session.started_at, v_session.finished_at);

  -- Half-open intervals must overlap in the same normalized map area.
  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_session.review_summary->'maps') AS recorded_maps(map)
    JOIN jsonb_array_elements(p_summary->'maps') AS contributed_maps(map)
      ON recorded_maps.map->>'area' = contributed_maps.map->>'area'
    CROSS JOIN LATERAL jsonb_array_elements(recorded_maps.map->'visits') AS recorded_visits(visit)
    CROSS JOIN LATERAL jsonb_array_elements(contributed_maps.map->'visits') AS contributed_visits(visit)
    WHERE (recorded_visits.visit->>'started_at')::TIMESTAMPTZ < (contributed_visits.visit->>'ended_at')::TIMESTAMPTZ
      AND (contributed_visits.visit->>'started_at')::TIMESTAMPTZ < (recorded_visits.visit->>'ended_at')::TIMESTAMPTZ
  ) THEN
    RAISE EXCEPTION 'No overlapping visits to the same map area were found' USING ERRCODE = '22023';
  END IF;

  -- Keep the original roster for timed-start retries. The session lock serializes new reports.
  IF NOT v_actor = ANY(v_session.participant_ids) AND (
    SELECT count(*) FROM (
      SELECT unnest(v_session.participant_ids)
      UNION
      SELECT user_id FROM public.party_run_contributions
      WHERE session_id = p_session_id AND user_id <> v_actor
    ) AS other_participants
  ) >= 6 THEN
    RAISE EXCEPTION 'This run already has six participants' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.party_run_contributions (session_id, user_id, summary)
  VALUES (p_session_id, v_actor, p_summary)
  ON CONFLICT (session_id, user_id) DO UPDATE SET summary = EXCLUDED.summary
    WHERE party_run_contributions.summary IS DISTINCT FROM EXCLUDED.summary;
END;
$$;

CREATE FUNCTION public.list_party_run_contributions(p_session_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'summary', c.summary) ORDER BY c.user_id), '[]'::JSONB)
  FROM public.party_run_contributions c
  JOIN public.party_run_sessions s ON s.id = c.session_id
  WHERE s.id = p_session_id AND s.status = 'completed' AND public.party_run_pilot_enabled(s.group_id);
$$;

REVOKE ALL ON FUNCTION public.validate_party_run_log_import(JSONB, TIMESTAMPTZ, TIMESTAMPTZ),
  public.import_party_run_session(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, JSONB),
  public.save_party_run_contribution(UUID, JSONB), public.list_party_run_contributions(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_party_run_session(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, JSONB),
  public.save_party_run_contribution(UUID, JSONB), public.list_party_run_contributions(UUID)
  TO authenticated;
