-- Private PoE1 run tracking is off until operators admit a shared workspace.
CREATE TABLE public.party_run_pilot_groups (
  group_id UUID PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE
);

CREATE TABLE public.party_run_sessions (
  id UUID PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  game TEXT NOT NULL CHECK (game = 'poe1'),
  league TEXT NOT NULL,
  recorder_id UUID NOT NULL,
  participant_ids UUID[] NOT NULL CHECK (
    cardinality(participant_ids) BETWEEN 2 AND 6 AND recorder_id = ANY(participant_ids)
  ),
  strategy_context JSONB,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ CHECK (finished_at >= started_at),
  status TEXT NOT NULL CHECK (status IN ('active', 'review', 'completed', 'discarded')),
  review_summary JSONB,
  reviewed_at TIMESTAMPTZ,
  CHECK ((status = 'active') = (finished_at IS NULL)),
  CHECK ((status = 'completed') = (review_summary IS NOT NULL AND reviewed_at IS NOT NULL))
);

-- Historical participant IDs intentionally survive a user leaving the group.
CREATE INDEX party_run_sessions_group_history_idx
  ON public.party_run_sessions (group_id, started_at DESC, id DESC)
  WHERE status <> 'discarded';
CREATE UNIQUE INDEX party_run_sessions_one_open_per_group_idx
  ON public.party_run_sessions (group_id) WHERE status IN ('active', 'review');

ALTER TABLE public.party_run_pilot_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_run_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_run_pilot_groups, public.party_run_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.party_run_pilot_groups TO service_role;

CREATE FUNCTION public.party_run_pilot_enabled(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.is_group_member(p_group_id) AND EXISTS (
    SELECT 1 FROM public.party_run_pilot_groups p
    JOIN public.groups g ON g.id = p.group_id
    WHERE p.group_id = p_group_id AND g.deleted_at IS NULL AND NOT g.is_solo AND g.game = 'poe1'
  );
$$;

CREATE FUNCTION public.list_party_run_sessions(p_group_id UUID)
RETURNS SETOF public.party_run_sessions
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.* FROM public.party_run_sessions s
  WHERE s.group_id = p_group_id AND s.status <> 'discarded' AND public.party_run_pilot_enabled(p_group_id)
  ORDER BY (s.status IN ('active', 'review')) DESC, s.started_at DESC, s.id DESC
  LIMIT 50;
$$;

CREATE FUNCTION public.start_party_run_session(
  p_group_id UUID, p_session_id UUID, p_recorder_id UUID, p_participant_ids UUID[]
)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group public.groups;
  v_session public.party_run_sessions;
  v_participants UUID[];
  v_strategy_context JSONB;
BEGIN
  IF NOT public.party_run_pilot_enabled(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NULL OR p_recorder_id IS NULL OR p_participant_ids IS NULL
     OR cardinality(p_participant_ids) NOT BETWEEN 2 AND 6 OR array_ndims(p_participant_ids) <> 1 THEN
    RAISE EXCEPTION 'Choose two to six group members and a recorder' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(DISTINCT member_id ORDER BY member_id) INTO v_participants
  FROM unnest(p_participant_ids) AS participants(member_id);
  IF array_position(v_participants, NULL) IS NOT NULL
     OR cardinality(v_participants) <> cardinality(p_participant_ids)
     OR p_recorder_id <> ALL(v_participants) THEN
    RAISE EXCEPTION 'Choose distinct participants and a recorder from the party' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = p_group_id FOR UPDATE;
  IF NOT FOUND OR NOT public.party_run_pilot_enabled(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  -- Teams can safely retry a start if the original response was lost.
  SELECT * INTO v_session FROM public.party_run_sessions WHERE id = p_session_id AND group_id = p_group_id;
  IF FOUND THEN
    IF v_session.recorder_id <> p_recorder_id OR v_session.participant_ids <> v_participants THEN
      RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
    END IF;
    RETURN v_session;
  END IF;

  IF EXISTS (SELECT 1 FROM public.party_run_sessions WHERE group_id = p_group_id AND status IN ('active', 'review')) THEN
    RAISE EXCEPTION 'Finish or discard the current party run first' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_participants) AS participants(member_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.group_members gm WHERE gm.group_id = p_group_id AND gm.user_id = participants.member_id
    )
  ) THEN
    RAISE EXCEPTION 'Participants must be current group members' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'id', s.id, 'name', s.name, 'setup_cutoff_at', s.setup_cutoff_at,
    'atlas_tree_url', s.atlas_tree_url, 'threads', s.threads,
    'map_requirements', s.map_requirements, 'map_cost', s.map_cost
  ) INTO v_strategy_context
  FROM public.strategies s WHERE s.id = v_group.current_strategy_id AND s.group_id = p_group_id;

  INSERT INTO public.party_run_sessions (
    id, group_id, game, league, recorder_id, participant_ids, strategy_context, started_at, status
  ) VALUES (
    p_session_id, p_group_id, v_group.game, v_group.league, p_recorder_id, v_participants,
    v_strategy_context, clock_timestamp(), 'active'
  ) ON CONFLICT (id) DO NOTHING RETURNING * INTO v_session;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.lock_party_run_session(p_session_id UUID)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  SELECT * INTO v_session FROM public.party_run_sessions
  WHERE id = p_session_id AND public.party_run_pilot_enabled(group_id) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.finish_party_run_session(p_session_id UUID)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.recorder_id <> auth.uid() AND NOT public.is_group_editor(v_session.group_id) THEN
    RAISE EXCEPTION 'Only the recorder or a workspace editor can finish this run' USING ERRCODE = '42501';
  END IF;
  IF v_session.status = 'discarded' THEN
    RAISE EXCEPTION 'This party run was discarded' USING ERRCODE = '55000';
  END IF;
  IF v_session.status = 'active' THEN
    UPDATE public.party_run_sessions SET status = 'review', finished_at = greatest(started_at, clock_timestamp())
    WHERE id = p_session_id RETURNING * INTO v_session;
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.discard_party_run_session(p_session_id UUID)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.recorder_id <> auth.uid() AND NOT public.is_group_editor(v_session.group_id) THEN
    RAISE EXCEPTION 'Only the recorder or a workspace editor can discard this run' USING ERRCODE = '42501';
  END IF;
  IF v_session.status = 'completed' THEN
    RAISE EXCEPTION 'This party run has already been saved' USING ERRCODE = '55000';
  END IF;
  IF v_session.status <> 'discarded' THEN
    UPDATE public.party_run_sessions
    SET status = 'discarded', finished_at = COALESCE(finished_at, greatest(started_at, clock_timestamp()))
    WHERE id = p_session_id RETURNING * INTO v_session;
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.validate_party_run_review(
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
       OR (v_map - ARRAY['area', 'visits']) <> '{}'::JSONB
       OR jsonb_typeof(v_map->'area') IS DISTINCT FROM 'string'
       OR char_length(btrim(v_map->>'area')) NOT BETWEEN 1 AND 120 OR v_map->>'area' ~ '[[:cntrl:]]'
       OR jsonb_typeof(v_map->'visits') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Invalid map evidence' USING ERRCODE = '22023';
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

CREATE FUNCTION public.save_party_run_review(p_session_id UUID, p_summary JSONB)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.recorder_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the assigned recorder can save this review' USING ERRCODE = '42501';
  END IF;
  IF v_session.status = 'completed' AND v_session.review_summary = p_summary THEN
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

REVOKE ALL ON FUNCTION public.party_run_pilot_enabled(UUID), public.list_party_run_sessions(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.finish_party_run_session(UUID),
  public.discard_party_run_session(UUID), public.save_party_run_review(UUID, JSONB),
  public.lock_party_run_session(UUID), public.validate_party_run_review(JSONB, TIMESTAMPTZ, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.party_run_pilot_enabled(UUID), public.list_party_run_sessions(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.finish_party_run_session(UUID),
  public.discard_party_run_session(UUID), public.save_party_run_review(UUID, JSONB)
  TO authenticated;
