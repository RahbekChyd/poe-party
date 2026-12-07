CREATE TABLE public.party_finder_discord_posts (
  listing_id UUID PRIMARY KEY REFERENCES public.party_finder_listings(id) ON DELETE CASCADE,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  result TEXT NOT NULL DEFAULT 'uncertain' CHECK (result IN ('uncertain', 'posted', 'rejected'))
);

CREATE TABLE public.party_finder_discord_cooldowns (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  retry_after TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.party_finder_discord_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_discord_cooldowns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.party_finder_discord_posts, public.party_finder_discord_cooldowns
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.party_finder_discord_eligible_listing(p_listing_id UUID, p_actor_id UUID)
RETURNS public.party_finder_listings LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.*
  FROM public.party_finder_listings l
  JOIN public.group_members m ON m.group_id = l.group_id AND m.user_id = p_actor_id AND m.role = 'admin'
  JOIN public.users u ON u.id = m.user_id AND u.poe_account_sub IS NOT NULL
  WHERE l.id = p_listing_id AND l.closed_at IS NULL AND l.moderated_at IS NULL
    AND l.expires_at > statement_timestamp()
    AND l.league = ANY(public.party_finder_public_league_names())
    AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

CREATE FUNCTION public.party_finder_discord_status(p_listing_id UUID, p_actor_id UUID)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_listing public.party_finder_listings;
  v_result TEXT;
BEGIN
  v_listing := public.party_finder_discord_eligible_listing(p_listing_id, p_actor_id);
  IF v_listing.id IS NULL THEN RETURN 'unavailable'; END IF;

  SELECT result INTO v_result FROM public.party_finder_discord_posts WHERE listing_id = p_listing_id;
  IF FOUND THEN RETURN v_result; END IF;

  IF EXISTS (
    SELECT 1 FROM public.party_finder_discord_posts p
    JOIN public.party_finder_listings l ON l.id = p.listing_id
    WHERE l.group_id = v_listing.group_id AND p.claimed_at > statement_timestamp() - INTERVAL '24 hours'
  ) OR EXISTS (
    SELECT 1 FROM public.party_finder_discord_cooldowns
    WHERE user_id = p_actor_id AND retry_after > statement_timestamp()
  ) THEN RETURN 'unavailable'; END IF;
  RETURN 'ready';
END;
$$;

CREATE FUNCTION public.claim_party_finder_discord_post(p_listing_id UUID, p_actor_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group_id UUID;
  v_status TEXT;
BEGIN
  -- Follow the Finder publishing and moderation lock order.
  SELECT g.id INTO v_group_id FROM public.groups g
  JOIN public.party_finder_listings l ON l.group_id = g.id
  WHERE l.id = p_listing_id FOR UPDATE OF g;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;

  PERFORM 1 FROM public.group_members m JOIN public.users u ON u.id = m.user_id
  WHERE m.group_id = v_group_id AND m.user_id = p_actor_id AND m.role = 'admin'
    AND u.poe_account_sub IS NOT NULL FOR SHARE OF m, u;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;

  PERFORM 1 FROM public.party_finder_listings WHERE id = p_listing_id FOR UPDATE;
  v_status := public.party_finder_discord_status(p_listing_id, p_actor_id);
  IF v_status <> 'ready' THEN RETURN jsonb_build_object('status', v_status); END IF;

  -- This upsert also serializes one organizer's claims across different groups.
  INSERT INTO public.party_finder_discord_cooldowns AS cooldown (user_id, retry_after)
  VALUES (p_actor_id, statement_timestamp() + INTERVAL '24 hours')
  ON CONFLICT (user_id) DO UPDATE SET retry_after = EXCLUDED.retry_after
  WHERE cooldown.retry_after <= statement_timestamp();
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;

  -- An interrupted call leaves a durable receipt and cannot send a duplicate.
  INSERT INTO public.party_finder_discord_posts (listing_id) VALUES (p_listing_id);

  RETURN (
    SELECT jsonb_build_object('status', 'claimed', 'league', l.league, 'roles', l.details->'roles')
    FROM public.party_finder_listings l WHERE l.id = p_listing_id
  );
END;
$$;

CREATE FUNCTION public.finish_party_finder_discord_post(p_listing_id UUID, p_result TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_result IS NULL OR p_result NOT IN ('posted', 'rejected') THEN
    RAISE EXCEPTION 'Invalid Discord post result' USING ERRCODE = '22023';
  END IF;
  UPDATE public.party_finder_discord_posts SET result = p_result
  WHERE listing_id = p_listing_id AND result = 'uncertain';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.party_finder_discord_eligible_listing(UUID, UUID),
  public.party_finder_discord_status(UUID, UUID),
  public.claim_party_finder_discord_post(UUID, UUID),
  public.finish_party_finder_discord_post(UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.party_finder_discord_status(UUID, UUID),
  public.claim_party_finder_discord_post(UUID, UUID),
  public.finish_party_finder_discord_post(UUID, TEXT) TO service_role;
