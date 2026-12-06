CREATE OR REPLACE FUNCTION public.get_party_finder_listing(p_listing_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_listing_fields(l) ||
    CASE WHEN (SELECT auth.uid()) IS NOT NULL
      THEN jsonb_build_object('viewer_is_party_member', public.is_group_member(l.group_id))
      ELSE '{}'::jsonb
    END
  FROM public.party_finder_listings l
  WHERE l.id = p_listing_id AND l.closed_at IS NULL AND l.moderated_at IS NULL
    AND l.expires_at > statement_timestamp() AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

REVOKE ALL ON FUNCTION public.get_party_finder_listing(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_party_finder_listing(UUID) TO anon, authenticated;
