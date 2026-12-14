ALTER TABLE public.party_run_sessions
  DROP CONSTRAINT party_run_sessions_game_check,
  ADD CONSTRAINT party_run_sessions_game_check CHECK (game IN ('poe1', 'poe2')),
  ADD CONSTRAINT party_run_sessions_poe2_manual_check CHECK (
    game <> 'poe2' OR review_summary IS NULL OR review_summary->>'source' IS NOT DISTINCT FROM 'manual'
  );

-- The pilot predicate continues to authorize PoE1 log analysis, rankings and valuation.
CREATE FUNCTION public.party_run_member_can_access(p_group_id UUID, p_game TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.is_group_member(p_group_id) AND EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = p_group_id AND g.deleted_at IS NULL AND (p_game IS NULL OR g.game = p_game)
  );
$$;

REVOKE ALL ON FUNCTION public.party_run_member_can_access(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.prevent_party_run_workspace_game_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- The workspace row lock serializes this check with starting a timed run.
  -- Restoring the recorded game makes an open run detached by an older change operable again.
  IF EXISTS (
    SELECT 1 FROM public.party_run_sessions r
    WHERE r.group_id = OLD.id AND r.status IN ('active', 'review') AND r.game <> NEW.game
  ) THEN
    RAISE EXCEPTION 'Save or discard the current party run before changing games' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_party_run_workspace_game_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER groups_prevent_open_party_run_game_change
  BEFORE UPDATE OF game ON public.groups
  FOR EACH ROW WHEN (OLD.game IS DISTINCT FROM NEW.game)
  EXECUTE FUNCTION public.prevent_party_run_workspace_game_change();

CREATE OR REPLACE FUNCTION public.list_party_run_sessions(p_group_id UUID)
RETURNS SETOF public.party_run_sessions
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.* FROM public.party_run_sessions s
  WHERE s.group_id = p_group_id AND s.status <> 'discarded'
    AND public.party_run_member_can_access(s.group_id, s.game)
  ORDER BY (s.status IN ('active', 'review')) DESC, s.started_at DESC, s.id DESC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.get_party_run_session(p_session_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT to_jsonb(s) FROM public.party_run_sessions s
  WHERE s.id = p_session_id AND s.status <> 'discarded'
    AND public.party_run_member_can_access(s.group_id, s.game);
$$;

CREATE OR REPLACE FUNCTION public.start_party_run_session(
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
  IF NOT public.party_run_member_can_access(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NULL OR p_recorder_id IS NULL OR p_participant_ids IS NULL
     OR cardinality(p_participant_ids) NOT BETWEEN 1 AND 6 OR array_ndims(p_participant_ids) <> 1 THEN
    RAISE EXCEPTION 'Choose one to six party members and a recorder' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(DISTINCT member_id ORDER BY member_id) INTO v_participants
  FROM unnest(p_participant_ids) AS participants(member_id);
  IF array_position(v_participants, NULL) IS NOT NULL
     OR cardinality(v_participants) <> cardinality(p_participant_ids)
     OR p_recorder_id <> ALL(v_participants) THEN
    RAISE EXCEPTION 'Choose distinct participants and a recorder from the party' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = p_group_id FOR UPDATE;
  IF NOT FOUND OR NOT public.party_run_member_can_access(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  -- Teams can safely retry a start if the original response was lost.
  SELECT * INTO v_session FROM public.party_run_sessions WHERE id = p_session_id AND group_id = p_group_id;
  IF FOUND THEN
    IF v_session.game <> v_group.game OR v_session.recorder_id <> p_recorder_id
       OR v_session.participant_ids <> v_participants THEN
      RAISE EXCEPTION 'This session ID has already been used' USING ERRCODE = '22023';
    END IF;
    RETURN v_session;
  END IF;

  IF EXISTS (SELECT 1 FROM public.party_run_sessions WHERE group_id = p_group_id AND status IN ('active', 'review')) THEN
    RAISE EXCEPTION 'Finish or discard the current party run first' USING ERRCODE = '55000';
  END IF;

  -- Keep participants current until the session insert commits.
  IF cardinality(v_participants) <> (
    SELECT count(*) FROM (
      SELECT gm.user_id FROM public.group_members gm
      WHERE gm.group_id = p_group_id AND gm.user_id = ANY(v_participants)
      ORDER BY gm.user_id FOR KEY SHARE
    ) AS current_participants
  ) THEN
    RAISE EXCEPTION 'Participants must be current group members' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'id', s.id, 'name', s.name, 'setup_cutoff_at', s.setup_cutoff_at
  ) || CASE WHEN v_group.game = 'poe1' THEN jsonb_build_object(
    'atlas_tree_url', s.atlas_tree_url, 'threads', s.threads,
    'map_requirements', s.map_requirements, 'map_cost', s.map_cost
  ) ELSE '{}'::JSONB END INTO v_strategy_context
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

CREATE OR REPLACE FUNCTION public.lock_party_run_session(p_session_id UUID)
RETURNS public.party_run_sessions
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  -- Use the same workspace-first lock order as starts and pilot mutations.
  PERFORM 1 FROM public.groups g
  JOIN public.party_run_sessions r ON r.group_id = g.id AND r.game = g.game
  WHERE r.id = p_session_id AND g.deleted_at IS NULL AND public.is_group_member(g.id)
  FOR SHARE OF g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session FROM public.party_run_sessions
  WHERE id = p_session_id AND public.party_run_member_can_access(group_id, game) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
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
  IF v_session.game = 'poe2' AND p_summary->>'source' IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION 'PoE2 party runs require a manual recap' USING ERRCODE = '22023';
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

REVOKE ALL ON FUNCTION public.list_party_run_sessions(UUID), public.get_party_run_session(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.save_party_run_review(UUID, JSONB),
  public.lock_party_run_session(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_party_run_sessions(UUID), public.get_party_run_session(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.save_party_run_review(UUID, JSONB)
  TO authenticated;
