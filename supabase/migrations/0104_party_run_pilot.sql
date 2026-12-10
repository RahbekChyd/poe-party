CREATE TABLE public.party_run_weekly_groups (
  group_id UUID PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE
);

CREATE TABLE public.party_run_pilot_assessments (
  session_id UUID PRIMARY KEY REFERENCES public.party_run_sessions(id) ON DELETE CASCADE,
  map_tier INTEGER CHECK (map_tier BETWEEN 1 AND 17),
  activity TEXT CHECK (char_length(activity) BETWEEN 1 AND 80 AND activity !~ '[[:cntrl:]]'),
  party_size INTEGER CHECK (party_size BETWEEN 1 AND 6),
  map_count INTEGER CHECK (map_count BETWEEN 1 AND 1000),
  score_withdrawn BOOLEAN NOT NULL DEFAULT false,
  submitted_membership_id UUID REFERENCES public.group_members(id) ON DELETE SET NULL,
  confirmed_membership_id UUID REFERENCES public.group_members(id) ON DELETE SET NULL,
  revision UUID NOT NULL DEFAULT gen_random_uuid(),
  CHECK (num_nonnulls(map_tier, activity, party_size) IN (0, 3)),
  CHECK (confirmed_membership_id IS NULL OR (map_count IS NOT NULL AND NOT score_withdrawn)),
  CHECK (confirmed_membership_id <> submitted_membership_id)
);

CREATE INDEX party_run_pilot_submitter_idx ON public.party_run_pilot_assessments (submitted_membership_id)
  WHERE submitted_membership_id IS NOT NULL;
CREATE INDEX party_run_pilot_confirmer_idx ON public.party_run_pilot_assessments (confirmed_membership_id)
  WHERE confirmed_membership_id IS NOT NULL;

ALTER TABLE public.party_run_weekly_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_run_pilot_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_run_weekly_groups, public.party_run_pilot_assessments
  FROM PUBLIC, anon, authenticated;

-- Older contributions have no reliable save time; leave their first shared date unknown.
ALTER TABLE public.party_run_sessions ADD COLUMN first_shared_at TIMESTAMPTZ;
CREATE INDEX party_run_sessions_first_shared_idx
  ON public.party_run_sessions (group_id, first_shared_at) WHERE first_shared_at IS NOT NULL;

CREATE FUNCTION public.record_party_run_first_share()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.party_run_contributions
    WHERE session_id = NEW.session_id AND user_id <> NEW.user_id
  ) THEN
    UPDATE public.party_run_sessions
    SET first_shared_at = clock_timestamp()
    WHERE id = NEW.session_id AND first_shared_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER party_run_contribution_first_share
  AFTER INSERT ON public.party_run_contributions
  FOR EACH ROW EXECUTE FUNCTION public.record_party_run_first_share();

CREATE FUNCTION public.invalidate_party_run_score_for_recap()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.party_run_pilot_assessments
  SET confirmed_membership_id = NULL, revision = gen_random_uuid()
  WHERE session_id = NEW.id AND map_count IS NOT NULL AND NOT score_withdrawn;
  RETURN NEW;
END;
$$;

CREATE TRIGGER party_run_score_recap_changed
  AFTER UPDATE OF review_summary ON public.party_run_sessions
  FOR EACH ROW WHEN (OLD.review_summary IS DISTINCT FROM NEW.review_summary)
  EXECUTE FUNCTION public.invalidate_party_run_score_for_recap();

CREATE FUNCTION public.invalidate_party_run_score_for_contribution()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.party_run_pilot_assessments a
  SET confirmed_membership_id = NULL, revision = gen_random_uuid()
  FROM public.group_members m
  WHERE a.session_id = OLD.session_id AND m.id = a.confirmed_membership_id AND m.user_id = OLD.user_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER party_run_score_contribution_changed
  AFTER UPDATE OF summary ON public.party_run_contributions
  FOR EACH ROW WHEN (OLD.summary IS DISTINCT FROM NEW.summary)
  EXECUTE FUNCTION public.invalidate_party_run_score_for_contribution();

CREATE TRIGGER party_run_score_contribution_deleted
  AFTER DELETE ON public.party_run_contributions
  FOR EACH ROW EXECUTE FUNCTION public.invalidate_party_run_score_for_contribution();

-- Count only positive, one-to-one overlaps, matching comparePartyRunLogs.
CREATE FUNCTION public.count_party_run_candidate_maps(p_recorded JSONB, p_contributed JSONB)
RETURNS INTEGER LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, public, pg_temp AS $$
  WITH recorded AS MATERIALIZED (
    SELECT m.ordinality AS map_id, m.value->>'area' AS area, m.value->'area_level' AS area_level,
      tstzrange((v.value->>'started_at')::timestamptz, (v.value->>'ended_at')::timestamptz, '[)') AS visit
    FROM jsonb_array_elements(p_recorded->'maps') WITH ORDINALITY AS m
    CROSS JOIN LATERAL jsonb_array_elements(m.value->'visits') AS v
  ), contributed AS MATERIALIZED (
    SELECT m.ordinality AS map_id, m.value->>'area' AS area, m.value->'area_level' AS area_level,
      tstzrange((v.value->>'started_at')::timestamptz, (v.value->>'ended_at')::timestamptz, '[)') AS visit
    FROM jsonb_array_elements(p_contributed->'maps') WITH ORDINALITY AS m
    CROSS JOIN LATERAL jsonb_array_elements(m.value->'visits') AS v
  ), pairs AS (
    SELECT DISTINCT r.map_id AS recorded_id, c.map_id AS contributed_id
    FROM recorded r
    JOIN contributed c ON r.area = c.area AND r.visit && c.visit
      AND (r.area_level IS NULL OR c.area_level IS NULL OR r.area_level = c.area_level)
  )
  SELECT count(*)::integer FROM (
    SELECT count(*) OVER (PARTITION BY recorded_id) AS recorded_matches,
      count(*) OVER (PARTITION BY contributed_id) AS contributed_matches
    FROM pairs
  ) unique_pairs WHERE recorded_matches = 1 AND contributed_matches = 1;
$$;

-- All pilot writers take the group lock first, including across different recaps
-- that might cover the same play window. Existing import/contribution writers
-- already lock the group and current actor membership before the session.
CREATE FUNCTION public.lock_party_run_for_pilot(p_session_id UUID)
RETURNS public.party_run_sessions LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group_id UUID;
  v_session public.party_run_sessions;
BEGIN
  SELECT g.id INTO v_group_id
  FROM public.groups g JOIN public.party_run_sessions s ON s.group_id = g.id
  WHERE s.id = p_session_id AND public.party_run_pilot_enabled(g.id)
  FOR UPDATE OF g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
  WHERE group_id = v_group_id AND user_id = auth.uid()
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  v_session := public.lock_party_run_session(p_session_id);
  IF v_session.status <> 'completed' OR v_session.review_summary->>'source' IS DISTINCT FROM 'client_log' THEN
    RAISE EXCEPTION 'A completed client log recap is required' USING ERRCODE = '55000';
  END IF;
  RETURN v_session;
END;
$$;

CREATE FUNCTION public.get_party_run_pilot(p_session_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_session public.party_run_sessions;
  v_assessment public.party_run_pilot_assessments;
  v_teammate JSONB;
  v_candidates INTEGER;
  v_membership_id UUID;
  v_opted_in BOOLEAN;
  v_can_edit BOOLEAN;
  v_revision TEXT;
  v_status TEXT;
  v_confirmed_by UUID;
BEGIN
  SELECT * INTO v_session FROM public.party_run_sessions
  WHERE id = p_session_id AND public.party_run_pilot_enabled(group_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_assessment FROM public.party_run_pilot_assessments WHERE session_id = p_session_id;
  SELECT EXISTS (SELECT 1 FROM public.party_run_weekly_groups WHERE group_id = v_session.group_id)
  INTO v_opted_in;
  v_can_edit := v_session.status = 'completed' AND v_session.review_summary->>'source' = 'client_log'
    AND (v_actor = v_session.recorder_id OR public.is_group_editor(v_session.group_id));
  v_status := CASE
    WHEN v_assessment.map_count IS NULL THEN 'none'
    WHEN v_assessment.score_withdrawn OR v_assessment.submitted_membership_id IS NULL THEN 'withdrawn'
    WHEN v_assessment.confirmed_membership_id IS NULL THEN 'pending'
    ELSE 'confirmed'
  END;
  IF v_status = 'confirmed' THEN
    SELECT user_id INTO v_confirmed_by FROM public.group_members WHERE id = v_assessment.confirmed_membership_id;
  END IF;
  IF v_opted_in AND v_status IN ('pending', 'confirmed') AND v_actor <> v_session.recorder_id THEN
    SELECT summary INTO v_teammate FROM public.party_run_contributions
    WHERE session_id = p_session_id AND user_id = v_actor;
    IF FOUND THEN
      SELECT id INTO v_membership_id FROM public.group_members
      WHERE group_id = v_session.group_id AND user_id = v_actor;
      v_candidates := public.count_party_run_candidate_maps(v_session.review_summary, v_teammate);
      v_revision := md5(v_assessment.revision::text || ':' || v_membership_id::text || ':' || v_teammate::text);
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'map_tier', v_assessment.map_tier, 'activity', v_assessment.activity, 'party_size', v_assessment.party_size,
    'score_status', v_status, 'map_count', v_assessment.map_count, 'candidate_maps', v_candidates,
    'confirmed_by', v_confirmed_by, 'revision', v_revision, 'opted_in', v_opted_in,
    'can_classify', coalesce(v_can_edit, false),
    'can_submit', coalesce(v_opted_in AND v_can_edit AND v_actor = v_session.recorder_id
      AND v_assessment.party_size >= 2, false),
    'can_confirm', coalesce(v_opted_in AND v_status = 'pending' AND v_revision IS NOT NULL
      AND v_candidates = v_assessment.map_count, false),
    'can_withdraw', v_status IN ('pending', 'confirmed')
      AND (v_actor = v_session.recorder_id OR public.is_group_admin(v_session.group_id))
  );
END;
$$;

CREATE FUNCTION public.list_party_run_classifications(p_group_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'session_id', a.session_id, 'map_tier', a.map_tier, 'activity', a.activity, 'party_size', a.party_size
  ) ORDER BY s.started_at DESC, s.id DESC), '[]'::jsonb)
  FROM public.list_party_run_sessions(p_group_id) s
  JOIN public.party_run_pilot_assessments a ON a.session_id = s.id
  WHERE a.activity IS NOT NULL;
$$;

CREATE FUNCTION public.get_party_run_session(p_session_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT to_jsonb(s) FROM public.party_run_sessions s
  WHERE s.id = p_session_id AND s.status <> 'discarded' AND public.party_run_pilot_enabled(s.group_id);
$$;

CREATE FUNCTION public.get_party_run_weekly(p_group_id UUID, p_week_start DATE DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_week DATE := coalesce(p_week_start, date_trunc('week', now() AT TIME ZONE 'UTC')::date);
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_league TEXT;
  v_opted_in BOOLEAN;
  v_maps BIGINT := 0;
  v_sessions BIGINT := 0;
  v_pending UUID[] := ARRAY[]::UUID[];
  v_shared_current BOOLEAN;
  v_shared_previous BOOLEAN;
BEGIN
  SELECT league INTO v_league FROM public.groups
  WHERE id = p_group_id AND public.party_run_pilot_enabled(id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Party run tracking is unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT isfinite(v_week) OR extract(isodow FROM v_week) <> 1 THEN
    RAISE EXCEPTION 'Choose a Monday for the UTC week' USING ERRCODE = '22023';
  END IF;
  v_start := v_week::timestamp AT TIME ZONE 'UTC';
  v_end := (v_week + 7)::timestamp AT TIME ZONE 'UTC';
  SELECT EXISTS (SELECT 1 FROM public.party_run_weekly_groups WHERE group_id = p_group_id)
  INTO v_opted_in;
  IF v_opted_in THEN
    SELECT coalesce(sum(a.map_count) FILTER (WHERE a.confirmed_membership_id IS NOT NULL), 0),
      count(*) FILTER (WHERE a.confirmed_membership_id IS NOT NULL),
      coalesce(array_agg(s.id ORDER BY s.started_at, s.id)
        FILTER (WHERE a.confirmed_membership_id IS NULL), ARRAY[]::UUID[])
    INTO v_maps, v_sessions, v_pending
    FROM public.party_run_sessions s
    JOIN public.party_run_pilot_assessments a ON a.session_id = s.id
    WHERE s.group_id = p_group_id AND s.league = v_league AND s.status = 'completed'
      AND s.started_at >= v_start AND s.started_at < v_end
      AND a.map_count IS NOT NULL AND a.submitted_membership_id IS NOT NULL AND NOT a.score_withdrawn;
  END IF;
  SELECT coalesce(bool_or(first_shared_at >= v_start AND first_shared_at < v_end), false),
    coalesce(bool_or(first_shared_at >= ((v_week - 7)::timestamp AT TIME ZONE 'UTC')
      AND first_shared_at < v_start), false)
  INTO v_shared_current, v_shared_previous
  FROM public.party_run_sessions
  WHERE group_id = p_group_id AND league = v_league AND status = 'completed'
    AND first_shared_at >= ((v_week - 7)::timestamp AT TIME ZONE 'UTC') AND first_shared_at < v_end;
  RETURN jsonb_build_object('week_start', v_week, 'opted_in', v_opted_in, 'maps', v_maps,
    'sessions', v_sessions, 'pending_session_ids', v_pending,
    'shared_this_week', v_shared_current, 'shared_previous_week', v_shared_previous);
END;
$$;

CREATE FUNCTION public.set_party_run_weekly_opt_in(p_group_id UUID, p_enabled BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.groups
  WHERE id = p_group_id AND public.party_run_pilot_enabled(id) AND public.is_group_admin(id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a workspace admin can change weekly scoring' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
  WHERE group_id = p_group_id AND user_id = auth.uid() AND role = 'admin'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a workspace admin can change weekly scoring' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Choose whether to enable weekly scoring' USING ERRCODE = '22023';
  ELSIF p_enabled THEN
    INSERT INTO public.party_run_weekly_groups (group_id) VALUES (p_group_id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.party_run_weekly_groups WHERE group_id = p_group_id;
    UPDATE public.party_run_pilot_assessments a
    SET score_withdrawn = true, confirmed_membership_id = NULL, revision = gen_random_uuid()
    FROM public.party_run_sessions s
    WHERE a.session_id = s.id AND s.group_id = p_group_id AND a.map_count IS NOT NULL AND NOT a.score_withdrawn;
  END IF;
END;
$$;

CREATE FUNCTION public.save_party_run_classification(
  p_session_id UUID, p_map_tier INTEGER, p_activity TEXT, p_party_size INTEGER
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_for_pilot(p_session_id);
  IF auth.uid() <> v_session.recorder_id AND NOT public.is_group_editor(v_session.group_id) THEN
    RAISE EXCEPTION 'Only the recorder or a workspace editor can classify this run' USING ERRCODE = '42501';
  END IF;
  IF p_map_tier IS NULL OR p_map_tier NOT BETWEEN 1 AND 17 OR p_party_size IS NULL
    OR p_party_size NOT BETWEEN 1 AND 6 OR p_activity IS NULL
    OR char_length(btrim(p_activity)) NOT BETWEEN 1 AND 80 OR p_activity ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Enter a map tier, activity and party size' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.party_run_pilot_assessments (session_id, map_tier, activity, party_size)
  VALUES (p_session_id, p_map_tier, btrim(p_activity), p_party_size)
  ON CONFLICT (session_id) DO UPDATE
  SET map_tier = EXCLUDED.map_tier, activity = EXCLUDED.activity, party_size = EXCLUDED.party_size,
    confirmed_membership_id = NULL, revision = gen_random_uuid(),
    score_withdrawn = party_run_pilot_assessments.score_withdrawn
      OR (EXCLUDED.party_size = 1 AND party_run_pilot_assessments.map_count IS NOT NULL)
  WHERE (party_run_pilot_assessments.map_tier, party_run_pilot_assessments.activity,
    party_run_pilot_assessments.party_size) IS DISTINCT FROM
    (EXCLUDED.map_tier, EXCLUDED.activity, EXCLUDED.party_size);
END;
$$;

CREATE FUNCTION public.submit_party_run_score(p_session_id UUID, p_map_count INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_session public.party_run_sessions;
  v_membership_id UUID;
BEGIN
  v_session := public.lock_party_run_for_pilot(p_session_id);
  IF auth.uid() <> v_session.recorder_id THEN
    RAISE EXCEPTION 'Only the recorder can submit a weekly tally' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_run_weekly_groups WHERE group_id = v_session.group_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.party_run_pilot_assessments WHERE session_id = p_session_id AND party_size >= 2
    ) THEN
    RAISE EXCEPTION 'Enable weekly scoring and classify a run with teammates first' USING ERRCODE = '55000';
  END IF;
  IF p_map_count IS NULL OR p_map_count NOT BETWEEN 1 AND jsonb_array_length(v_session.review_summary->'maps') THEN
    RAISE EXCEPTION 'Enter a shared map tally within the saved log count' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_membership_id FROM public.group_members
  WHERE group_id = v_session.group_id AND user_id = auth.uid();
  UPDATE public.party_run_pilot_assessments
  SET map_count = p_map_count, score_withdrawn = false, submitted_membership_id = v_membership_id,
    confirmed_membership_id = NULL, revision = gen_random_uuid()
  WHERE session_id = p_session_id AND
    (map_count IS DISTINCT FROM p_map_count OR submitted_membership_id IS DISTINCT FROM v_membership_id OR score_withdrawn);
END;
$$;

CREATE FUNCTION public.confirm_party_run_score(p_session_id UUID, p_map_count INTEGER, p_revision TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_session public.party_run_sessions;
  v_assessment public.party_run_pilot_assessments;
  v_actor UUID := auth.uid();
  v_membership_id UUID;
  v_teammate JSONB;
BEGIN
  v_session := public.lock_party_run_for_pilot(p_session_id);
  IF v_actor = v_session.recorder_id THEN
    RAISE EXCEPTION 'A different teammate must confirm this run' USING ERRCODE = '42501';
  END IF;
  SELECT summary INTO v_teammate FROM public.party_run_contributions
  WHERE session_id = p_session_id AND user_id = v_actor FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Save your own teammate log before confirming' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_membership_id FROM public.group_members
  WHERE group_id = v_session.group_id AND user_id = v_actor;
  SELECT * INTO v_assessment FROM public.party_run_pilot_assessments WHERE session_id = p_session_id FOR UPDATE;
  IF NOT FOUND OR v_assessment.map_count IS NULL OR v_assessment.submitted_membership_id IS NULL
    OR v_assessment.score_withdrawn
    OR NOT EXISTS (SELECT 1 FROM public.party_run_weekly_groups WHERE group_id = v_session.group_id) THEN
    RAISE EXCEPTION 'This run is not awaiting a weekly confirmation' USING ERRCODE = '55000';
  END IF;
  IF p_revision IS DISTINCT FROM md5(v_assessment.revision::text || ':' || v_membership_id::text || ':' || v_teammate::text)
    OR p_map_count IS DISTINCT FROM v_assessment.map_count THEN
    RAISE EXCEPTION 'Review the current tally and log before confirming' USING ERRCODE = '22023';
  END IF;
  IF v_assessment.confirmed_membership_id = v_membership_id THEN RETURN; END IF;
  IF v_assessment.confirmed_membership_id IS NOT NULL THEN
    RAISE EXCEPTION 'Another teammate has confirmed this tally' USING ERRCODE = '55000';
  END IF;
  IF public.count_party_run_candidate_maps(v_session.review_summary, v_teammate) <> v_assessment.map_count THEN
    RAISE EXCEPTION 'The shared map candidates do not agree with the tally' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.party_run_sessions s
    JOIN public.party_run_pilot_assessments a ON a.session_id = s.id
    WHERE s.group_id = v_session.group_id AND s.league = v_session.league AND s.id <> p_session_id
      AND a.submitted_membership_id IS NOT NULL AND a.confirmed_membership_id IS NOT NULL
      AND s.started_at < v_session.finished_at AND v_session.started_at < s.finished_at
  ) THEN
    RAISE EXCEPTION 'An overlapping run already counts toward this workspace total' USING ERRCODE = '55000';
  END IF;
  UPDATE public.party_run_pilot_assessments SET confirmed_membership_id = v_membership_id WHERE session_id = p_session_id;
END;
$$;

CREATE FUNCTION public.withdraw_party_run_score(p_session_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.party_run_sessions;
BEGIN
  v_session := public.lock_party_run_for_pilot(p_session_id);
  IF auth.uid() <> v_session.recorder_id AND NOT public.is_group_admin(v_session.group_id) THEN
    RAISE EXCEPTION 'Only the recorder or a workspace admin can withdraw this tally' USING ERRCODE = '42501';
  END IF;
  UPDATE public.party_run_pilot_assessments
  SET score_withdrawn = true, confirmed_membership_id = NULL, revision = gen_random_uuid()
  WHERE session_id = p_session_id AND map_count IS NOT NULL AND NOT score_withdrawn;
END;
$$;

REVOKE ALL ON FUNCTION public.record_party_run_first_share(), public.invalidate_party_run_score_for_recap(),
  public.invalidate_party_run_score_for_contribution(), public.count_party_run_candidate_maps(JSONB, JSONB),
  public.lock_party_run_for_pilot(UUID)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_party_run_pilot(UUID), public.list_party_run_classifications(UUID),
  public.get_party_run_session(UUID),
  public.get_party_run_weekly(UUID, DATE), public.set_party_run_weekly_opt_in(UUID, BOOLEAN),
  public.save_party_run_classification(UUID, INTEGER, TEXT, INTEGER), public.submit_party_run_score(UUID, INTEGER),
  public.confirm_party_run_score(UUID, INTEGER, TEXT), public.withdraw_party_run_score(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_party_run_pilot(UUID), public.list_party_run_classifications(UUID),
  public.get_party_run_session(UUID),
  public.get_party_run_weekly(UUID, DATE), public.set_party_run_weekly_opt_in(UUID, BOOLEAN),
  public.save_party_run_classification(UUID, INTEGER, TEXT, INTEGER), public.submit_party_run_score(UUID, INTEGER),
  public.confirm_party_run_score(UUID, INTEGER, TEXT), public.withdraw_party_run_score(UUID)
  TO authenticated;
