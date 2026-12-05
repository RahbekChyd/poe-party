-- Keep version 1 recaps readable while allowing the log's numeric map area level.
CREATE OR REPLACE FUNCTION public.validate_party_run_review(
  p_summary JSONB, p_started_at TIMESTAMPTZ, p_finished_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_map JSONB;
  v_visit JSONB;
  v_ranges TSTZRANGE[] := ARRAY[]::TSTZRANGE[];
  v_visit_start TIMESTAMPTZ;
  v_visit_end TIMESTAMPTZ;
  v_map_count NUMERIC;
  v_minutes NUMERIC;
  v_area_level NUMERIC;
  v_utc_timestamp CONSTANT TEXT := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$';
BEGIN
  IF jsonb_typeof(p_summary) IS DISTINCT FROM 'object' OR p_summary->'version' IS DISTINCT FROM '1'::JSONB
     OR octet_length(p_summary::TEXT) > 250000 THEN
    RAISE EXCEPTION 'Invalid party run review' USING ERRCODE = '22023';
  END IF;

  IF p_summary->>'source' = 'manual' THEN
    IF (p_summary - ARRAY['version', 'source', 'reported_map_count', 'reported_minutes']) <> '{}'::JSONB
       OR jsonb_typeof(p_summary->'reported_map_count') IS DISTINCT FROM 'number'
       OR jsonb_typeof(p_summary->'reported_minutes') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Enter a map count and session minutes' USING ERRCODE = '22023';
    END IF;
    v_map_count := (p_summary->>'reported_map_count')::NUMERIC;
    v_minutes := (p_summary->>'reported_minutes')::NUMERIC;
    IF v_map_count NOT BETWEEN 0 AND 1000 OR v_map_count <> trunc(v_map_count)
       OR v_minutes <= 0 OR v_minutes > 1440 THEN
      RAISE EXCEPTION 'Enter a valid map count and session duration' USING ERRCODE = '22023';
    END IF;
    RETURN;
  END IF;

  IF p_summary->>'source' IS DISTINCT FROM 'client_log'
     OR (p_summary - ARRAY['version', 'source', 'maps']) <> '{}'::JSONB
     OR jsonb_typeof(p_summary->'maps') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid party run evidence' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_summary->'maps') NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Choose at least one map from the session' USING ERRCODE = '22023';
  END IF;

  FOR v_map IN SELECT value FROM jsonb_array_elements(p_summary->'maps') LOOP
    IF jsonb_typeof(v_map) IS DISTINCT FROM 'object'
       OR (v_map - ARRAY['area', 'visits', 'area_level']) <> '{}'::JSONB
       OR jsonb_typeof(v_map->'area') IS DISTINCT FROM 'string'
       OR char_length(btrim(v_map->>'area')) NOT BETWEEN 1 AND 120 OR v_map->>'area' ~ '[[:cntrl:]]'
       OR jsonb_typeof(v_map->'visits') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Invalid map evidence' USING ERRCODE = '22023';
    END IF;
    IF v_map ? 'area_level' THEN
      IF jsonb_typeof(v_map->'area_level') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'Map area level must be a whole number between 1 and 100' USING ERRCODE = '22023';
      END IF;
      v_area_level := (v_map->>'area_level')::NUMERIC;
      IF v_area_level NOT BETWEEN 1 AND 100 OR v_area_level <> trunc(v_area_level) THEN
        RAISE EXCEPTION 'Map area level must be a whole number between 1 and 100' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF jsonb_array_length(v_map->'visits') NOT BETWEEN 1 AND 1000 THEN
      RAISE EXCEPTION 'A map needs at least one visit' USING ERRCODE = '22023';
    END IF;
    FOR v_visit IN SELECT value FROM jsonb_array_elements(v_map->'visits') LOOP
      IF jsonb_typeof(v_visit) IS DISTINCT FROM 'object'
         OR (v_visit - ARRAY['started_at', 'ended_at']) <> '{}'::JSONB
         OR COALESCE(v_visit->>'started_at', '') !~ v_utc_timestamp
         OR COALESCE(v_visit->>'ended_at', '') !~ v_utc_timestamp THEN
        RAISE EXCEPTION 'Invalid map visit timestamps' USING ERRCODE = '22023';
      END IF;
      v_visit_start := (v_visit->>'started_at')::TIMESTAMPTZ;
      v_visit_end := (v_visit->>'ended_at')::TIMESTAMPTZ;
      IF v_visit_start < p_started_at OR v_visit_end > p_finished_at OR v_visit_start >= v_visit_end THEN
        RAISE EXCEPTION 'Map visits must fit within the session' USING ERRCODE = '22023';
      END IF;
      IF cardinality(v_ranges) >= 1000 THEN
        RAISE EXCEPTION 'Too many map visits in this session' USING ERRCODE = '22023';
      END IF;
      v_ranges := array_append(v_ranges, tstzrange(v_visit_start, v_visit_end, '[)'));
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT lower(visit) AS started_at, lag(upper(visit)) OVER (ORDER BY lower(visit), upper(visit)) AS previous_end
      FROM unnest(v_ranges) AS visits(visit)
    ) AS ordered_visits WHERE started_at < previous_end
  ) THEN
    RAISE EXCEPTION 'Map visits must not overlap' USING ERRCODE = '22023';
  END IF;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
  RAISE EXCEPTION 'Invalid map visit timestamps' USING ERRCODE = '22023';
END;
$$;

-- Omitted levels from old clients are compatible only when all original evidence matches.
CREATE FUNCTION public.merge_compatible_party_run_log_levels(p_saved JSONB, p_incoming JSONB)
RETURNS JSONB
LANGUAGE plpgsql IMMUTABLE STRICT
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_saved = p_incoming THEN
    RETURN p_saved;
  END IF;
  IF jsonb_typeof(p_saved) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_incoming) IS DISTINCT FROM 'object'
     OR octet_length(p_incoming::TEXT) > 250000 THEN
    RETURN NULL;
  END IF;
  IF (p_saved - 'maps') IS DISTINCT FROM (p_incoming - 'maps')
     OR p_saved->>'source' IS DISTINCT FROM 'client_log'
     OR jsonb_typeof(p_saved->'maps') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_incoming->'maps') IS DISTINCT FROM 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_saved->'maps') <> jsonb_array_length(p_incoming->'maps') THEN
    RETURN NULL;
  END IF;

  RETURN (
    SELECT CASE WHEN bool_and(CASE
      WHEN jsonb_typeof(saved.map) = 'object' AND jsonb_typeof(incoming.map) = 'object' THEN
        (saved.map - 'area_level') = (incoming.map - 'area_level')
        AND (NOT (saved.map ? 'area_level' AND incoming.map ? 'area_level')
          OR saved.map->'area_level' = incoming.map->'area_level')
      ELSE false
    END) THEN jsonb_set(p_saved, '{maps}', jsonb_agg(incoming.map || saved.map ORDER BY ordinality)) END
    FROM jsonb_array_elements(p_saved->'maps') WITH ORDINALITY AS saved(map, ordinality)
    JOIN jsonb_array_elements(p_incoming->'maps') WITH ORDINALITY AS incoming(map, ordinality)
      USING (ordinality)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.merge_compatible_party_run_log_levels(JSONB, JSONB)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.import_party_run_session(
  p_group_id UUID, p_session_id UUID, p_started_at TIMESTAMPTZ, p_finished_at TIMESTAMPTZ, p_summary JSONB
)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_group public.groups;
  v_session public.party_run_sessions;
  v_merged_summary JSONB;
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
       OR v_session.started_at <> p_started_at OR v_session.finished_at <> p_finished_at THEN
      RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
    END IF;
    v_merged_summary := public.merge_compatible_party_run_log_levels(v_session.review_summary, p_summary);
    IF v_merged_summary IS NULL THEN
      RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
    END IF;
  ELSE
    -- Reopening the same file can enrich its original recap, even after a page refresh.
    FOR v_session IN SELECT * FROM public.party_run_sessions
      WHERE group_id = p_group_id AND recorder_id = v_actor AND status = 'completed'
        AND started_at = p_started_at AND finished_at = p_finished_at
      ORDER BY id
    LOOP
      v_merged_summary := public.merge_compatible_party_run_log_levels(v_session.review_summary, p_summary);
      EXIT WHEN v_merged_summary IS NOT NULL;
    END LOOP;
  END IF;

  IF v_merged_summary IS NOT NULL THEN
    IF v_merged_summary IS DISTINCT FROM v_session.review_summary THEN
      PERFORM public.validate_party_run_log_import(v_merged_summary, p_started_at, p_finished_at);
      UPDATE public.party_run_sessions SET review_summary = v_merged_summary
      WHERE id = v_session.id RETURNING * INTO v_session;
    END IF;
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

CREATE OR REPLACE FUNCTION public.save_party_run_review(p_session_id UUID, p_summary JSONB)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.recorder_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the assigned recorder can save this review' USING ERRCODE = '42501';
  END IF;
  IF v_session.status = 'completed'
     AND public.merge_compatible_party_run_log_levels(v_session.review_summary, p_summary) = v_session.review_summary THEN
    RETURN v_session;
  END IF;
  IF v_session.status <> 'review' THEN
    RAISE EXCEPTION 'This party run is not awaiting review' USING ERRCODE = '55000';
  END IF;
  PERFORM public.validate_party_run_review(p_summary, v_session.started_at, v_session.finished_at);
  UPDATE public.party_run_sessions
  SET status = 'completed', review_summary = p_summary, reviewed_at = greatest(finished_at, clock_timestamp())
  WHERE id = p_session_id RETURNING * INTO v_session;
  RETURN v_session;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_party_run_contribution(p_session_id UUID, p_summary JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_group_id UUID;
  v_session public.party_run_sessions;
  v_saved_summary JSONB;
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

  SELECT summary INTO v_saved_summary
  FROM public.party_run_contributions WHERE session_id = p_session_id AND user_id = v_actor;
  p_summary := coalesce(public.merge_compatible_party_run_log_levels(v_saved_summary, p_summary), p_summary);
  PERFORM public.validate_party_run_log_import(p_summary, v_session.started_at, v_session.finished_at);
  IF p_summary = v_saved_summary THEN
    RETURN;
  END IF;

  -- Half-open intervals must overlap in the same area, with no known level conflict.
  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_session.review_summary->'maps') AS recorded_maps(map)
    JOIN jsonb_array_elements(p_summary->'maps') AS contributed_maps(map)
      ON recorded_maps.map->>'area' = contributed_maps.map->>'area'
      AND (NOT (recorded_maps.map ? 'area_level' AND contributed_maps.map ? 'area_level')
        OR recorded_maps.map->'area_level' = contributed_maps.map->'area_level')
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
