CREATE TABLE public.party_strategy_setup_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id UUID NOT NULL REFERENCES public.strategies(id) ON DELETE CASCADE,
  league TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  name TEXT NOT NULL,
  setup JSONB NOT NULL CHECK (jsonb_typeof(setup) = 'object'),
  published_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  withdrawn_at TIMESTAMPTZ,
  UNIQUE (strategy_id, version)
);

CREATE TABLE public.party_run_shared_setups (
  session_id UUID PRIMARY KEY REFERENCES public.party_run_sessions(id) ON DELETE CASCADE,
  version_id UUID NOT NULL REFERENCES public.party_strategy_setup_versions(id) ON DELETE CASCADE
);
CREATE INDEX party_run_shared_setups_version_idx ON public.party_run_shared_setups (version_id);

-- A league has no public popularity results until reviewed by an operator.
CREATE TABLE public.party_strategy_popularity_leagues (league TEXT PRIMARY KEY);

ALTER TABLE public.party_strategy_setup_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_run_shared_setups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_strategy_popularity_leagues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_strategy_setup_versions, public.party_run_shared_setups,
  public.party_strategy_popularity_leagues FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.party_strategy_public_league(p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.party_finder_public_leagues WHERE p_league = ANY(leagues)
  );
$$;

CREATE FUNCTION public.party_strategy_setup_payload(p_strategy public.strategies)
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'description', p_strategy.description, 'atlas_tree_url', p_strategy.atlas_tree_url,
    'scarabs', p_strategy.scarabs, 'threads', p_strategy.threads,
    'map_trade_link', p_strategy.map_trade_link, 'map_requirements', p_strategy.map_requirements,
    'map_cost', p_strategy.map_cost, 'difficulty', p_strategy.difficulty
  );
$$;

CREATE FUNCTION public.set_party_strategy_popularity_league(p_league TEXT, p_enabled BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_league IS NULL OR p_enabled IS NULL OR (p_enabled AND NOT EXISTS (
    SELECT 1 FROM public.party_finder_public_leagues
    WHERE p_league = ANY(leagues) AND verified_at > statement_timestamp() - INTERVAL '30 minutes'
  )) THEN
    RAISE EXCEPTION 'Choose a verified public PoE1 league' USING ERRCODE = '22023';
  END IF;
  IF p_enabled THEN
    INSERT INTO public.party_strategy_popularity_leagues (league) VALUES (p_league) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.party_strategy_popularity_leagues WHERE league = p_league;
  END IF;
END;
$$;

CREATE FUNCTION public.withdraw_party_strategy_versions()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.party_strategy_setup_versions
  SET withdrawn_at = clock_timestamp()
  WHERE strategy_id = NEW.id AND withdrawn_at IS NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER party_strategy_versions_on_unpublish
  AFTER UPDATE OF group_id, visibility, is_active, source_strategy_id ON public.strategies
  FOR EACH ROW WHEN (
    OLD.visibility = 'public' AND OLD.is_active AND OLD.source_strategy_id IS NULL
    AND (NEW.visibility <> 'public' OR NOT NEW.is_active OR NEW.source_strategy_id IS NOT NULL
      OR NEW.group_id <> OLD.group_id)
  )
  EXECUTE FUNCTION public.withdraw_party_strategy_versions();

CREATE FUNCTION public.list_party_strategy_setup_versions(p_strategy_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'version', v.version, 'published_at', v.published_at
  ) ORDER BY v.version DESC), '[]'::jsonb)
  FROM public.strategies s
  JOIN public.groups g ON g.id = s.group_id
  JOIN public.party_strategy_setup_versions v ON v.strategy_id = s.id AND v.league = g.league
  WHERE s.id = p_strategy_id AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
    AND g.game = 'poe1' AND g.deleted_at IS NULL
    AND public.is_group_member(g.id) AND v.withdrawn_at IS NULL;
$$;

CREATE FUNCTION public.publish_party_strategy_setup_version(p_strategy_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group UUID;
  v_league TEXT;
  v_strategy public.strategies;
  v_setup JSONB;
  v_latest public.party_strategy_setup_versions;
  v_id UUID;
BEGIN
  SELECT s.group_id INTO v_group FROM public.strategies s WHERE s.id = p_strategy_id;
  SELECT g.league INTO v_league FROM public.groups g
  WHERE g.id = v_group AND g.game = 'poe1' AND g.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared strategy setup is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
  WHERE group_id = v_group AND user_id = auth.uid() AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared strategy setup is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_strategy FROM public.strategies
  WHERE id = p_strategy_id AND group_id = v_group AND visibility = 'public' AND is_active
    AND source_strategy_id IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.party_strategy_public_league(v_league) THEN
    RAISE EXCEPTION 'Publish an original strategy in a verified public PoE1 league first' USING ERRCODE = '22023';
  END IF;

  v_setup := public.party_strategy_setup_payload(v_strategy);
  SELECT * INTO v_latest FROM public.party_strategy_setup_versions
  WHERE strategy_id = p_strategy_id ORDER BY version DESC LIMIT 1;
  IF v_latest.withdrawn_at IS NULL AND v_latest.league = v_league
    AND v_latest.name = v_strategy.name AND v_latest.setup = v_setup THEN
    RETURN v_latest.id;
  END IF;
  INSERT INTO public.party_strategy_setup_versions (strategy_id, league, version, name, setup)
  VALUES (p_strategy_id, v_league, coalesce(v_latest.version, 0) + 1, v_strategy.name, v_setup)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.get_party_run_shared_setup(p_session_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'can_attach', public.is_group_admin(r.group_id)
      AND r.status = 'completed' AND r.review_summary->>'source' = 'client_log'
      AND public.party_strategy_public_league(r.league),
    'can_detach', public.is_group_admin(r.group_id) AND t.version_id IS NOT NULL,
    'assigned', t.version_id IS NOT NULL,
    'setup', CASE WHEN s.id IS NOT NULL AND source.id IS NOT NULL AND v.withdrawn_at IS NULL
      AND public.party_strategy_public_league(v.league) THEN jsonb_build_object(
        'id', v.id, 'name', v.name, 'version', v.version, 'published_at', v.published_at
      ) ELSE NULL END
  )
  FROM public.party_run_sessions r
  LEFT JOIN public.party_run_shared_setups t ON t.session_id = r.id
  LEFT JOIN public.party_strategy_setup_versions v ON v.id = t.version_id
  LEFT JOIN public.strategies s ON s.id = v.strategy_id AND s.visibility = 'public' AND s.is_active
    AND s.source_strategy_id IS NULL
  LEFT JOIN public.groups source ON source.id = s.group_id AND source.game = 'poe1'
    AND source.league = v.league AND source.deleted_at IS NULL
  WHERE r.id = p_session_id AND public.party_run_pilot_enabled(r.group_id);
$$;

CREATE FUNCTION public.list_party_run_setup_versions(p_session_id UUID, p_search TEXT DEFAULT '')
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('id', v.id, 'name', v.name, 'version', v.version, 'published_at', v.published_at)
    ORDER BY v.published_at DESC, v.id
  ), '[]'::jsonb)
  FROM (
    SELECT v.id, v.name, v.version, v.published_at
    FROM public.party_run_sessions r
    JOIN public.party_strategy_setup_versions v ON v.league = r.league AND v.published_at <= r.started_at
    JOIN public.strategies s ON s.id = v.strategy_id
    JOIN public.groups source ON source.id = s.group_id
    WHERE r.id = p_session_id AND public.party_run_pilot_enabled(r.group_id) AND public.is_group_admin(r.group_id)
      AND r.status = 'completed' AND r.review_summary->>'source' = 'client_log'
      AND source.game = 'poe1' AND source.deleted_at IS NULL AND source.league = r.league
      AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
      AND v.withdrawn_at IS NULL AND public.party_strategy_public_league(r.league)
      AND strpos(lower(v.name), lower(left(btrim(coalesce(p_search, '')), 100))) > 0
    ORDER BY v.published_at DESC, v.id LIMIT 30
  ) v;
$$;

CREATE FUNCTION public.set_party_run_shared_setup(p_session_id UUID, p_version_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_run public.party_run_sessions;
BEGIN
  v_run := public.lock_party_run_for_pilot(p_session_id);
  IF NOT public.is_group_admin(v_run.group_id) THEN
    RAISE EXCEPTION 'Only a workspace admin can share run setup use' USING ERRCODE = '42501';
  END IF;
  IF p_version_id IS NULL THEN
    DELETE FROM public.party_run_shared_setups WHERE session_id = p_session_id;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.party_strategy_setup_versions v
    JOIN public.strategies s ON s.id = v.strategy_id
    JOIN public.groups g ON g.id = s.group_id
    WHERE v.id = p_version_id AND v.league = v_run.league AND v.withdrawn_at IS NULL
      AND v.published_at <= v_run.started_at AND public.party_strategy_public_league(v.league)
      AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
      AND g.league = v.league AND g.game = 'poe1' AND g.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Choose a public setup version from this league published before the run' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.party_run_shared_setups t
    JOIN public.party_run_sessions r ON r.id = t.session_id
    WHERE r.group_id = v_run.group_id AND r.league = v_run.league AND r.id <> p_session_id
      AND r.started_at < v_run.finished_at AND v_run.started_at < r.finished_at
  ) THEN
    RAISE EXCEPTION 'An overlapping recap already shares a setup version' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public.party_run_shared_setups (session_id, version_id)
  VALUES (p_session_id, p_version_id)
  ON CONFLICT (session_id) DO UPDATE SET version_id = EXCLUDED.version_id;
END;
$$;

CREATE FUNCTION public.get_party_strategy_popularity(p_strategy_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'version', totals.version, 'published_at', totals.published_at,
    'parties', totals.parties, 'runs', totals.runs
  ) ORDER BY totals.version DESC), '[]'::jsonb)
  FROM (
    SELECT v.version, v.published_at, count(DISTINCT r.group_id) AS parties, count(*) AS runs
    FROM public.strategies s
    JOIN public.groups publisher ON publisher.id = s.group_id
    JOIN public.party_strategy_popularity_leagues enabled ON enabled.league = publisher.league
    JOIN public.party_strategy_setup_versions v ON v.strategy_id = s.id AND v.league = publisher.league
    JOIN public.party_run_shared_setups t ON t.version_id = v.id
    JOIN public.party_run_sessions r ON r.id = t.session_id AND r.league = v.league
    JOIN public.groups party ON party.id = r.group_id AND party.game = 'poe1'
      AND party.league = r.league AND party.deleted_at IS NULL
    WHERE s.id = p_strategy_id AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
      AND publisher.game = 'poe1' AND publisher.deleted_at IS NULL AND public.party_strategy_public_league(v.league)
      AND v.withdrawn_at IS NULL AND r.status = 'completed' AND r.review_summary->>'source' = 'client_log'
    GROUP BY v.id HAVING count(DISTINCT r.group_id) >= 3
    ORDER BY v.version DESC
    LIMIT 20
  ) totals;
$$;

CREATE FUNCTION public.list_public_party_strategy_setup_versions(p_strategy_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'name', v.name, 'version', v.version, 'published_at', v.published_at
  ) ORDER BY v.version DESC), '[]'::jsonb)
  FROM (
    SELECT v.id, v.name, v.version, v.published_at
    FROM public.party_strategy_setup_versions v
    JOIN public.strategies s ON s.id = v.strategy_id
    JOIN public.groups g ON g.id = s.group_id
    WHERE s.id = p_strategy_id AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
      AND g.game = 'poe1' AND g.deleted_at IS NULL AND g.league = v.league
      AND public.party_strategy_public_league(v.league) AND v.withdrawn_at IS NULL
    ORDER BY v.version DESC LIMIT 20
  ) v;
$$;

CREATE FUNCTION public.get_public_party_strategy_setup_version(p_version_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.setup
  FROM public.party_strategy_setup_versions v
  JOIN public.strategies s ON s.id = v.strategy_id
  JOIN public.groups g ON g.id = s.group_id
  WHERE v.id = p_version_id AND s.visibility = 'public' AND s.is_active AND s.source_strategy_id IS NULL
    AND g.game = 'poe1' AND g.deleted_at IS NULL AND g.league = v.league
    AND public.party_strategy_public_league(v.league) AND v.withdrawn_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.party_strategy_public_league(TEXT),
  public.party_strategy_setup_payload(public.strategies), public.withdraw_party_strategy_versions(),
  public.set_party_strategy_popularity_league(TEXT, BOOLEAN), public.list_party_strategy_setup_versions(UUID),
  public.publish_party_strategy_setup_version(UUID), public.get_party_run_shared_setup(UUID),
  public.list_party_run_setup_versions(UUID, TEXT), public.set_party_run_shared_setup(UUID, UUID),
  public.get_party_strategy_popularity(UUID), public.list_public_party_strategy_setup_versions(UUID),
  public.get_public_party_strategy_setup_version(UUID) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.set_party_strategy_popularity_league(TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_party_strategy_setup_versions(UUID), public.publish_party_strategy_setup_version(UUID),
  public.get_party_run_shared_setup(UUID), public.list_party_run_setup_versions(UUID, TEXT),
  public.set_party_run_shared_setup(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_party_strategy_popularity(UUID), public.list_public_party_strategy_setup_versions(UUID),
  public.get_public_party_strategy_setup_version(UUID) TO anon, authenticated;
