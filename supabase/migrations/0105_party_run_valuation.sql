-- Leave earlier captures unclassified. The quote market can differ from the stash league.
ALTER TABLE public.stash_snapshots ADD COLUMN captured_league TEXT;
ALTER TABLE public.stash_tabs ADD COLUMN contents_verified BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE public.party_run_valuations (
  session_id UUID PRIMARY KEY REFERENCES public.party_run_sessions(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  before_id UUID REFERENCES public.snapshot_value_history(id) ON DELETE SET NULL,
  after_id UUID REFERENCES public.snapshot_value_history(id) ON DELETE SET NULL,
  tab_ids TEXT[] NOT NULL,
  before_chaos NUMERIC NOT NULL,
  after_chaos NUMERIC NOT NULL,
  costs_chaos NUMERIC NOT NULL CHECK (costs_chaos >= 0),
  map_count INTEGER NOT NULL CHECK (map_count > 0),
  elapsed_seconds NUMERIC NOT NULL CHECK (elapsed_seconds > 0),
  before_completed_at TIMESTAMPTZ NOT NULL,
  after_completed_at TIMESTAMPTZ NOT NULL,
  before_priced_at TIMESTAMPTZ NOT NULL,
  after_priced_at TIMESTAMPTZ NOT NULL,
  pricing_source TEXT NOT NULL,
  pricing_market TEXT NOT NULL,
  pricing_version TEXT NOT NULL
);

ALTER TABLE public.party_run_valuations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_run_valuations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.party_run_eligible_loot_captures(
  p_run public.party_run_sessions, p_owner UUID
) RETURNS TABLE (
  id UUID, started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, side TEXT,
  pricing JSONB, tabs JSONB
) LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT h.id, snap.started_at, snap.completed_at,
    CASE WHEN snap.completed_at <= p_run.started_at THEN 'before' ELSE 'after' END,
    snap.pricing_summary, eligible.tabs
  FROM public.stash_snapshots snap
  JOIN public.snapshot_value_history h ON h.snapshot_id = snap.id
    AND h.group_id = snap.group_id AND h.user_id = snap.user_id
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id', tab_id, 'name', name, 'chaos', chaos) ORDER BY tab_id) AS tabs
    FROM (
      SELECT t.poe_tab_id AS tab_id, t.name, coalesce(sum(i.price_chaos), 0) AS chaos
      FROM public.stash_tabs t
      LEFT JOIN public.stash_items i ON i.tab_id = t.id
        AND i.user_id = t.user_id AND i.group_id = t.group_id AND NOT i.is_excluded
      WHERE t.snapshot_id = snap.id AND t.user_id = snap.user_id AND t.group_id = snap.group_id
        AND t.contents_verified
      GROUP BY t.id
      HAVING count(i.id) FILTER (WHERE i.price_chaos IS NULL) = 0
    ) verified
  ) eligible
  WHERE snap.group_id = p_run.group_id AND snap.user_id = p_owner AND snap.status = 'completed'
    AND snap.captured_league = p_run.league AND eligible.tabs IS NOT NULL
    AND snap.pricing_summary->>'status' = 'complete'
    AND nullif(snap.pricing_summary->>'source', '') IS NOT NULL
    AND nullif(snap.pricing_summary->>'pricing_league', '') IS NOT NULL
    AND nullif(snap.pricing_summary->>'version', '') IS NOT NULL
    AND nullif(snap.pricing_summary->>'priced_at', '') IS NOT NULL
    AND snap.started_at <= snap.completed_at
    AND (snap.completed_at <= p_run.started_at OR snap.started_at >= p_run.finished_at);
$$;

CREATE FUNCTION public.list_party_run_loot_captures(p_session_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_run public.party_run_sessions;
BEGIN
  SELECT * INTO v_run FROM public.party_run_sessions WHERE id = p_session_id
    AND public.party_run_pilot_enabled(group_id) AND public.is_group_editor(group_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run loot captures are unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_run.status <> 'completed' OR v_run.review_summary->>'source' IS DISTINCT FROM 'client_log' THEN
    RETURN jsonb_build_object('before', '[]'::jsonb, 'after', '[]'::jsonb);
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'before', coalesce(jsonb_agg(capture ORDER BY completed_at DESC, id) FILTER (WHERE side = 'before'), '[]'::jsonb),
      'after', coalesce(jsonb_agg(capture ORDER BY completed_at, id) FILTER (WHERE side = 'after'), '[]'::jsonb)
    )
    FROM (
      SELECT c.id, c.completed_at, c.side, jsonb_build_object(
        'id', c.id, 'started_at', c.started_at, 'completed_at', c.completed_at,
        'pricing_source', c.pricing->>'source', 'pricing_market', c.pricing->>'pricing_league',
        'pricing_version', c.pricing->>'version',
        'tabs', (SELECT jsonb_agg(tab - 'chaos' ORDER BY tab->>'id') FROM jsonb_array_elements(c.tabs) AS tab)
      ) AS capture
      FROM public.party_run_eligible_loot_captures(v_run, auth.uid()) c
    ) choices
  );
END;
$$;

CREATE FUNCTION public.get_party_run_valuation(p_session_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.party_run_sessions s
    WHERE s.id = p_session_id AND public.party_run_pilot_enabled(s.group_id)
  ) THEN
    RAISE EXCEPTION 'Run valuation is unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT to_jsonb(v) || jsonb_build_object(
      'net_chaos', net.chaos,
      'chaos_per_map', net.chaos / v.map_count,
      'chaos_per_hour', net.chaos * 3600 / v.elapsed_seconds
    )
    FROM public.party_run_valuations v
    CROSS JOIN LATERAL (SELECT v.after_chaos - v.before_chaos - v.costs_chaos AS chaos) net
    WHERE v.session_id = p_session_id
  );
END;
$$;

CREATE FUNCTION public.save_party_run_valuation(
  p_session_id UUID, p_before_id UUID, p_after_id UUID, p_tab_ids TEXT[], p_costs_chaos NUMERIC
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group UUID;
  v_actor UUID := auth.uid();
  v_run public.party_run_sessions;
  v_pair RECORD;
BEGIN
  SELECT group_id INTO v_group FROM public.party_run_sessions WHERE id = p_session_id;
  PERFORM 1 FROM public.groups WHERE id = v_group AND game = 'poe1' AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run valuation is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.group_members
    WHERE group_id = v_group AND user_id = v_actor AND role IN ('admin', 'editor') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run valuation is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_run FROM public.party_run_sessions WHERE id = p_session_id AND group_id = v_group FOR UPDATE;
  IF NOT FOUND OR v_run.status <> 'completed' OR v_run.review_summary->>'source' IS DISTINCT FROM 'client_log' THEN
    RAISE EXCEPTION 'Choose a completed log recap' USING ERRCODE = '22023';
  END IF;
  IF p_before_id IS NULL OR p_after_id IS NULL OR p_before_id = p_after_id
    OR p_costs_chaos IS NULL OR p_costs_chaos < 0 OR p_costs_chaos::text IN ('NaN','Infinity','-Infinity')
    OR coalesce(cardinality(p_tab_ids), 0) = 0
    OR cardinality(p_tab_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_tab_ids) AS id)
  THEN
    RAISE EXCEPTION 'Choose two captures, matching loot tabs, and nonnegative costs' USING ERRCODE = '22023';
  END IF;

  -- Price coverage, exclusions and both snapshots come from a single consistent read.
  WITH eligible AS MATERIALIZED (
    SELECT * FROM public.party_run_eligible_loot_captures(v_run, v_actor)
    WHERE id IN (p_before_id, p_after_id)
  )
  SELECT b.completed_at AS before_completed_at, a.completed_at AS after_completed_at,
    b.pricing AS before_pricing, a.pricing AS after_pricing,
    before_tabs.chaos AS before_chaos, after_tabs.chaos AS after_chaos
  INTO v_pair
  FROM eligible b CROSS JOIN eligible a
  CROSS JOIN LATERAL (
    SELECT sum((tab->>'chaos')::numeric) AS chaos, count(*) AS tab_count
    FROM jsonb_array_elements(b.tabs) AS tab WHERE tab->>'id' = ANY(p_tab_ids)
  ) before_tabs
  CROSS JOIN LATERAL (
    SELECT sum((tab->>'chaos')::numeric) AS chaos, count(*) AS tab_count
    FROM jsonb_array_elements(a.tabs) AS tab WHERE tab->>'id' = ANY(p_tab_ids)
  ) after_tabs
  WHERE b.id = p_before_id AND b.side = 'before' AND a.id = p_after_id AND a.side = 'after'
    AND b.pricing->>'source' = a.pricing->>'source'
    AND b.pricing->>'pricing_league' = a.pricing->>'pricing_league'
    AND b.pricing->>'version' = a.pricing->>'version'
    AND before_tabs.tab_count = cardinality(p_tab_ids) AND after_tabs.tab_count = cardinality(p_tab_ids);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose available captures with the same priced loot tabs and pricing method' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.party_run_valuations AS valuation (
    session_id, owner_id, before_id, after_id, tab_ids, before_chaos, after_chaos, costs_chaos,
    map_count, elapsed_seconds, before_completed_at, after_completed_at, before_priced_at,
    after_priced_at, pricing_source, pricing_market, pricing_version
  ) VALUES (
    p_session_id, v_actor, p_before_id, p_after_id, ARRAY(SELECT unnest(p_tab_ids) ORDER BY 1),
    v_pair.before_chaos, v_pair.after_chaos, p_costs_chaos,
    jsonb_array_length(v_run.review_summary->'maps'), extract(epoch FROM v_run.finished_at - v_run.started_at),
    v_pair.before_completed_at, v_pair.after_completed_at,
    (v_pair.before_pricing->>'priced_at')::timestamptz, (v_pair.after_pricing->>'priced_at')::timestamptz,
    v_pair.before_pricing->>'source', v_pair.before_pricing->>'pricing_league', v_pair.before_pricing->>'version'
  ) ON CONFLICT (session_id) DO UPDATE SET
    before_id = EXCLUDED.before_id, after_id = EXCLUDED.after_id, tab_ids = EXCLUDED.tab_ids,
    before_chaos = EXCLUDED.before_chaos, after_chaos = EXCLUDED.after_chaos,
    costs_chaos = EXCLUDED.costs_chaos, map_count = EXCLUDED.map_count, elapsed_seconds = EXCLUDED.elapsed_seconds,
    before_completed_at = EXCLUDED.before_completed_at, after_completed_at = EXCLUDED.after_completed_at,
    before_priced_at = EXCLUDED.before_priced_at, after_priced_at = EXCLUDED.after_priced_at,
    pricing_source = EXCLUDED.pricing_source, pricing_market = EXCLUDED.pricing_market, pricing_version = EXCLUDED.pricing_version
  WHERE valuation.owner_id = v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the organizer who linked the captures can replace this estimate' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.party_run_eligible_loot_captures(public.party_run_sessions, UUID),
  public.list_party_run_loot_captures(UUID), public.get_party_run_valuation(UUID),
  public.save_party_run_valuation(UUID, UUID, UUID, TEXT[], NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_party_run_loot_captures(UUID), public.get_party_run_valuation(UUID),
  public.save_party_run_valuation(UUID, UUID, UUID, TEXT[], NUMERIC) TO authenticated;
