-- Drain legacy starters and publishers before taking locks on sessions and
-- listings. They acquire a workspace row lock before touching either table.
-- Nest the table locks because the CLI uses an implicit extended-protocol
-- batch. This keeps the locks through the migration and its history insert.
DO $$
BEGIN
  LOCK TABLE public.groups IN EXCLUSIVE MODE;
END;
$$;

-- Keep the preview RPC while eligibility now follows PoE1 workspace membership.
CREATE OR REPLACE FUNCTION public.party_run_pilot_enabled(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.is_group_member(p_group_id) AND EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = p_group_id AND g.deleted_at IS NULL AND g.game = 'poe1'
  );
$$;

-- Preserve the prior run cohort as read-only history so an in-flight legacy
-- eligibility read can finish without blocking the rollout on a table drop.
REVOKE ALL ON public.party_run_pilot_groups FROM service_role;
GRANT SELECT ON public.party_run_pilot_groups TO service_role;

ALTER TABLE public.party_run_sessions
  DROP CONSTRAINT party_run_sessions_check,
  ADD CONSTRAINT party_run_sessions_participants_check CHECK (
    cardinality(participant_ids) BETWEEN 1 AND 6 AND recorder_id = ANY(participant_ids)
  );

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
  IF NOT public.party_run_pilot_enabled(p_group_id) OR NOT public.is_group_editor(p_group_id) THEN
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

CREATE FUNCTION public.my_workspaces_are_single_member()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(bool_and(NOT EXISTS (
    SELECT 1 FROM public.group_members teammate
    WHERE teammate.group_id = membership.group_id AND teammate.user_id <> membership.user_id
  )), false)
  FROM public.group_members membership
  JOIN public.groups g ON g.id = membership.group_id AND g.deleted_at IS NULL
  WHERE membership.user_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.set_party_gameplay_role(p_group_id UUID, p_member_id UUID, p_gameplay_role TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_role TEXT := NULLIF(regexp_replace(p_gameplay_role, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
BEGIN
  IF char_length(v_role) > 40 THEN
    RAISE EXCEPTION 'Gameplay role must be at most 40 characters' USING ERRCODE = '22023';
  END IF;

  UPDATE public.group_members gm
  SET gameplay_role = v_role
  FROM public.groups g
  WHERE g.id = p_group_id AND g.deleted_at IS NULL
    AND gm.group_id = g.id AND gm.user_id = p_member_id
    AND v_caller IS NOT NULL AND (gm.user_id = v_caller OR public.is_group_admin(g.id));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gameplay role cannot be changed for this member' USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;

CREATE TABLE public.party_finder_suspended_groups (
  group_id UUID PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE,
  suspended_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);

ALTER TABLE public.party_finder_suspended_groups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_finder_suspended_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.party_finder_suspended_groups TO service_role;

-- A historical listing establishes prior admission. Moderated listings with a
-- current admission row stay taken down without suspending their whole party.
-- A missing admission row after publication also covers direct operator removals.
DO $$
BEGIN
  LOCK TABLE public.party_finder_listings, public.party_finder_pilot_groups IN SHARE ROW EXCLUSIVE MODE;
END;
$$;

INSERT INTO public.party_finder_suspended_groups (group_id)
SELECT DISTINCT l.group_id FROM public.party_finder_listings l
WHERE NOT EXISTS (SELECT 1 FROM public.party_finder_pilot_groups p WHERE p.group_id = l.group_id);

UPDATE public.party_finder_listings l SET closed_at = statement_timestamp()
FROM public.party_finder_suspended_groups suspended
WHERE suspended.group_id = l.group_id AND l.closed_at IS NULL;

CREATE FUNCTION public.get_party_finder_league()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT league FROM public.party_finder_pilot;
$$;

CREATE OR REPLACE FUNCTION public.party_finder_eligible_group(p_group_id UUID, p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.groups g
    JOIN public.party_finder_pilot config ON config.league = g.league
    WHERE g.id = p_group_id AND g.game = 'poe1' AND g.league = p_league AND g.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.party_finder_suspended_groups suspended WHERE suspended.group_id = g.id)
  );
$$;

CREATE OR REPLACE FUNCTION public.publish_party_finder_listing(
  p_group_id UUID, p_title TEXT, p_roles TEXT, p_activity TEXT, p_schedule TEXT,
  p_gateway TEXT, p_language TEXT, p_loot_split TEXT
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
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

  SELECT * INTO v_listing FROM public.party_finder_listings
    WHERE group_id = p_group_id AND closed_at IS NULL FOR UPDATE;
  IF v_listing.id IS NOT NULL AND v_listing.moderated_at IS NULL
    AND v_listing.league = v_league AND v_listing.expires_at > statement_timestamp() THEN
    UPDATE public.party_finder_listings SET title = v_title, roles = btrim(p_roles),
      activity = btrim(p_activity), schedule = btrim(p_schedule), gateway = btrim(p_gateway),
      language = btrim(p_language), loot_split = btrim(p_loot_split),
      expires_at = statement_timestamp() + INTERVAL '7 days'
    WHERE id = v_listing.id;
  ELSE
    IF (SELECT count(*) FROM public.party_finder_listings
      WHERE group_id = p_group_id AND created_at > statement_timestamp() - INTERVAL '1 day') >= 3
    THEN RAISE EXCEPTION 'This group has reached its daily listing limit'; END IF;
    UPDATE public.party_finder_listings SET closed_at = statement_timestamp() WHERE id = v_listing.id;
    INSERT INTO public.party_finder_listings (
      group_id, league, title, roles, activity, schedule, gateway, language, loot_split, expires_at
    ) VALUES (
      p_group_id, v_league, v_title, btrim(p_roles), btrim(p_activity), btrim(p_schedule),
      btrim(p_gateway), btrim(p_language), btrim(p_loot_split), statement_timestamp() + INTERVAL '7 days'
    ) RETURNING id INTO v_listing.id;
  END IF;
  RETURN v_listing.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.moderate_party_finder_listing(p_listing_id UUID, p_suspend_group BOOLEAN DEFAULT false)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group_id UUID;
BEGIN
  -- Match the publishing lock order, including takedowns of older listings.
  SELECT g.id INTO v_group_id FROM public.groups g
  JOIN public.party_finder_listings l ON l.group_id = g.id
  WHERE l.id = p_listing_id FOR UPDATE OF g;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.party_finder_listings
  SET moderated_at = coalesce(moderated_at, statement_timestamp()),
    closed_at = coalesce(closed_at, statement_timestamp())
  WHERE id = p_listing_id;

  IF p_suspend_group THEN
    INSERT INTO public.party_finder_suspended_groups (group_id) VALUES (v_group_id)
    ON CONFLICT (group_id) DO NOTHING;
    UPDATE public.party_finder_listings SET closed_at = statement_timestamp()
    WHERE group_id = v_group_id AND closed_at IS NULL;
  END IF;
END;
$$;

DROP TABLE public.party_finder_pilot_groups;

REVOKE ALL ON FUNCTION public.party_run_pilot_enabled(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.my_workspaces_are_single_member(),
  public.set_party_gameplay_role(UUID, UUID, TEXT), public.get_party_finder_league(),
  public.party_finder_eligible_group(UUID, TEXT), public.moderate_party_finder_listing(UUID, BOOLEAN),
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.party_run_pilot_enabled(UUID),
  public.start_party_run_session(UUID, UUID, UUID, UUID[]), public.my_workspaces_are_single_member(),
  public.set_party_gameplay_role(UUID, UUID, TEXT),
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_party_finder_league() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_party_finder_listing(UUID, BOOLEAN) TO service_role;
