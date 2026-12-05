-- Closed recruitment pilot. An operator configures the league and admits groups.
CREATE TABLE public.party_finder_pilot (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  league TEXT NOT NULL CHECK (btrim(league) <> '')
);

CREATE TABLE public.party_finder_pilot_groups (
  group_id UUID PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE
);

CREATE TABLE public.party_finder_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  league TEXT NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 70),
  roles TEXT NOT NULL CHECK (char_length(roles) BETWEEN 1 AND 120),
  activity TEXT NOT NULL CHECK (char_length(activity) BETWEEN 1 AND 100),
  schedule TEXT NOT NULL CHECK (char_length(schedule) BETWEEN 1 AND 140),
  gateway TEXT NOT NULL CHECK (char_length(gateway) BETWEEN 1 AND 40),
  language TEXT NOT NULL CHECK (char_length(language) BETWEEN 1 AND 40),
  loot_split TEXT NOT NULL CHECK (char_length(loot_split) BETWEEN 1 AND 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  moderated_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX party_finder_listing_open_per_group
  ON public.party_finder_listings (group_id) WHERE closed_at IS NULL;
CREATE INDEX party_finder_listings_group_history ON public.party_finder_listings (group_id, created_at DESC);

CREATE TABLE public.party_finder_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.party_finder_listings(id) ON DELETE CASCADE,
  applicant_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK (char_length(note) BETWEEN 1 AND 400),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  decided_at TIMESTAMPTZ,
  organizer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  trial_played BOOLEAN NOT NULL DEFAULT false,
  played_again BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (listing_id, applicant_id)
);

CREATE INDEX party_finder_applications_actor ON public.party_finder_applications (applicant_id, created_at DESC);

CREATE TABLE public.party_finder_reports (
  listing_id UUID NOT NULL REFERENCES public.party_finder_listings(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (listing_id, reporter_id)
);

CREATE INDEX party_finder_reports_actor ON public.party_finder_reports (reporter_id, created_at DESC);

ALTER TABLE public.party_finder_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_pilot_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_finder_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.party_finder_pilot, public.party_finder_pilot_groups, public.party_finder_listings,
  public.party_finder_applications, public.party_finder_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.party_finder_pilot, public.party_finder_pilot_groups,
  public.party_finder_listings, public.party_finder_applications, public.party_finder_reports TO service_role;

CREATE FUNCTION public.party_finder_eligible_group(p_group_id UUID, p_league TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.groups g
      JOIN public.party_finder_pilot_groups pg ON pg.group_id = g.id
      JOIN public.party_finder_pilot pilot ON pilot.league = g.league
     WHERE g.id = p_group_id AND g.game = 'poe1' AND g.league = p_league
       AND NOT g.is_solo AND g.deleted_at IS NULL
  );
$$;

CREATE FUNCTION public.party_finder_listing_fields(p_listing public.party_finder_listings)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', p_listing.id, 'game', 'poe1', 'league', p_listing.league,
    'title', p_listing.title, 'roles', p_listing.roles, 'activity', p_listing.activity,
    'schedule', p_listing.schedule, 'gateway', p_listing.gateway, 'language', p_listing.language,
    'loot_split', p_listing.loot_split, 'expires_at', p_listing.expires_at
  );
$$;

CREATE FUNCTION public.list_party_finder_listings()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(public.party_finder_listing_fields(l) ORDER BY l.created_at DESC, l.id), '[]'::jsonb)
  FROM public.party_finder_listings l
  WHERE l.closed_at IS NULL AND l.moderated_at IS NULL AND l.expires_at > statement_timestamp()
    AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

CREATE FUNCTION public.get_party_finder_listing(p_listing_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.party_finder_listing_fields(l)
  FROM public.party_finder_listings l
  WHERE l.id = p_listing_id AND l.closed_at IS NULL AND l.moderated_at IS NULL
    AND l.expires_at > statement_timestamp() AND public.party_finder_eligible_group(l.group_id, l.league);
$$;

CREATE FUNCTION public.my_party_finder_groups()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'name', g.name, 'listing', CASE WHEN l.id IS NOT NULL THEN public.party_finder_listing_fields(l) END,
    'listing_id', l.id,
    'listing_open', coalesce(l.closed_at IS NULL AND l.expires_at > statement_timestamp(), false)
  ) ORDER BY g.name, g.id), '[]'::jsonb)
  FROM public.groups g
  JOIN public.group_members gm ON gm.group_id = g.id AND gm.user_id = auth.uid() AND gm.role = 'admin'
  JOIN public.users u ON u.id = gm.user_id AND u.poe_account_sub IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT * FROM public.party_finder_listings
    WHERE group_id = g.id AND league = g.league AND moderated_at IS NULL
    ORDER BY created_at DESC, id LIMIT 1
  ) l ON true
  WHERE public.party_finder_eligible_group(g.id, g.league);
$$;

CREATE FUNCTION public.publish_party_finder_listing(
  p_group_id UUID, p_title TEXT, p_roles TEXT, p_activity TEXT, p_schedule TEXT,
  p_gateway TEXT, p_language TEXT, p_loot_split TEXT
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_league TEXT;
  v_listing public.party_finder_listings;
BEGIN
  SELECT league INTO v_league FROM public.groups WHERE id = p_group_id FOR UPDATE;
  IF NOT public.is_group_admin(p_group_id)
    OR NOT public.party_finder_eligible_group(p_group_id, v_league)
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'This group is outside the Finder pilot' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_listing FROM public.party_finder_listings
    WHERE group_id = p_group_id AND closed_at IS NULL FOR UPDATE;
  IF v_listing.id IS NOT NULL AND v_listing.league = v_league AND v_listing.expires_at > statement_timestamp() THEN
    UPDATE public.party_finder_listings SET title = btrim(p_title), roles = btrim(p_roles),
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
      p_group_id, v_league, btrim(p_title), btrim(p_roles), btrim(p_activity), btrim(p_schedule),
      btrim(p_gateway), btrim(p_language), btrim(p_loot_split), statement_timestamp() + INTERVAL '7 days'
    ) RETURNING id INTO v_listing.id;
  END IF;
  RETURN v_listing.id;
END;
$$;

CREATE FUNCTION public.close_party_finder_listing(p_listing_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.party_finder_listings SET closed_at = coalesce(closed_at, statement_timestamp())
  WHERE id = p_listing_id AND public.is_group_admin(group_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing unavailable' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE FUNCTION public.apply_to_party_finder_listing(p_listing_id UUID, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_listing public.party_finder_listings;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_actor AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'Connect a verified PoE account first' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('party-finder:' || v_actor::text, 0));
  SELECT * INTO v_listing FROM public.party_finder_listings WHERE id = p_listing_id FOR UPDATE;
  IF v_listing.id IS NULL OR v_listing.closed_at IS NOT NULL OR v_listing.moderated_at IS NOT NULL
    OR v_listing.expires_at <= statement_timestamp()
    OR NOT public.party_finder_eligible_group(v_listing.group_id, v_listing.league)
    OR public.is_group_member(v_listing.group_id)
  THEN RAISE EXCEPTION 'This listing is unavailable for applications' USING ERRCODE = '42501'; END IF;

  IF EXISTS (SELECT 1 FROM public.party_finder_applications WHERE listing_id = p_listing_id AND applicant_id = v_actor)
  THEN RETURN; END IF;

  IF (SELECT count(*) FROM public.party_finder_applications
    WHERE applicant_id = v_actor AND created_at > statement_timestamp() - INTERVAL '1 day') >= 10
  THEN RAISE EXCEPTION 'You have reached the daily application limit'; END IF;

  INSERT INTO public.party_finder_applications (listing_id, applicant_id, note)
    VALUES (p_listing_id, v_actor, btrim(p_note));
END;
$$;

CREATE FUNCTION public.my_party_finder_applications()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(item.payload ORDER BY item.created_at DESC, item.id), '[]'::jsonb)
  FROM (
    SELECT a.id, a.created_at, jsonb_build_object(
      'id', a.id, 'listing_id', l.id, 'title', l.title, 'note', a.note,
      'status', CASE
        WHEN a.status = 'pending' AND (l.closed_at IS NOT NULL OR l.expires_at <= statement_timestamp()) THEN 'closed'
        ELSE a.status
      END,
      'is_applicant', a.applicant_id = auth.uid(), 'trial_played', a.trial_played,
      'played_again', a.played_again,
      'contact_name', CASE
        WHEN a.status <> 'accepted' OR NOT EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = l.group_id AND gm.user_id = organizer.id AND gm.role = 'admin'
        ) THEN NULL
        WHEN a.applicant_id = auth.uid() THEN organizer.poe_account_name
        WHEN a.organizer_id = auth.uid() THEN applicant.poe_account_name
      END
    ) AS payload
    FROM public.party_finder_applications a
    JOIN public.party_finder_listings l ON l.id = a.listing_id
    JOIN public.users applicant ON applicant.id = a.applicant_id AND applicant.poe_account_sub IS NOT NULL
    LEFT JOIN public.users organizer ON organizer.id = a.organizer_id AND organizer.poe_account_sub IS NOT NULL
    WHERE (a.applicant_id = auth.uid() OR public.is_group_admin(l.group_id))
      AND l.moderated_at IS NULL
      AND public.party_finder_eligible_group(l.group_id, l.league)
    ORDER BY a.created_at DESC, a.id LIMIT 100
  ) item;
$$;

CREATE FUNCTION public.decide_party_finder_application(p_application_id UUID, p_action TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_listing public.party_finder_listings;
  v_application public.party_finder_applications;
BEGIN
  SELECT l.* INTO v_listing FROM public.party_finder_listings l
    JOIN public.party_finder_applications a ON a.listing_id = l.id
    WHERE a.id = p_application_id FOR UPDATE OF l;
  SELECT * INTO v_application FROM public.party_finder_applications WHERE id = p_application_id FOR UPDATE;

  IF v_application.id IS NULL OR v_listing.moderated_at IS NOT NULL
    OR NOT public.party_finder_eligible_group(v_listing.group_id, v_listing.league)
  THEN RAISE EXCEPTION 'Application unavailable' USING ERRCODE = '42501'; END IF;

  IF p_action = 'withdraw' AND v_application.applicant_id = auth.uid()
    AND v_application.status IN ('pending', 'accepted') THEN
    UPDATE public.party_finder_applications SET status = 'withdrawn', decided_at = statement_timestamp()
      WHERE id = p_application_id;
    RETURN;
  END IF;

  IF NOT public.is_group_admin(v_listing.group_id)
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND poe_account_sub IS NOT NULL)
  THEN RAISE EXCEPTION 'Application unavailable' USING ERRCODE = '42501'; END IF;

  IF p_action IN ('accepted', 'declined') AND v_application.status = 'pending'
    AND v_listing.closed_at IS NULL AND v_listing.expires_at > statement_timestamp() THEN
    UPDATE public.party_finder_applications SET status = p_action, organizer_id = auth.uid(),
      decided_at = statement_timestamp() WHERE id = p_application_id;
  ELSIF p_action = 'trial_played' AND v_application.status = 'accepted' THEN
    UPDATE public.party_finder_applications SET trial_played = true WHERE id = p_application_id;
  ELSIF p_action = 'played_again' AND v_application.status = 'accepted' AND v_application.trial_played THEN
    UPDATE public.party_finder_applications SET played_again = true WHERE id = p_application_id;
  ELSE
    RAISE EXCEPTION 'This action is unavailable for the application';
  END IF;
END;
$$;

CREATE FUNCTION public.report_party_finder_listing(p_listing_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_actor AND poe_account_sub IS NOT NULL)
    OR public.get_party_finder_listing(p_listing_id) IS NULL
  THEN RAISE EXCEPTION 'This listing is unavailable for reporting' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('party-finder:' || v_actor::text, 0));
  IF EXISTS (SELECT 1 FROM public.party_finder_reports WHERE listing_id = p_listing_id AND reporter_id = v_actor)
  THEN RETURN; END IF;

  IF (SELECT count(*) FROM public.party_finder_reports
    WHERE reporter_id = v_actor AND created_at > statement_timestamp() - INTERVAL '1 day') >= 5
  THEN RAISE EXCEPTION 'You have reached the daily report limit'; END IF;

  INSERT INTO public.party_finder_reports (listing_id, reporter_id, reason)
    VALUES (p_listing_id, v_actor, btrim(p_reason));
END;
$$;

CREATE FUNCTION public.moderate_party_finder_listing(p_listing_id UUID, p_suspend_group BOOLEAN DEFAULT false)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_group_id UUID;
BEGIN
  UPDATE public.party_finder_listings
    SET moderated_at = statement_timestamp(), closed_at = coalesce(closed_at, statement_timestamp())
    WHERE id = p_listing_id RETURNING group_id INTO v_group_id;
  IF p_suspend_group THEN DELETE FROM public.party_finder_pilot_groups WHERE group_id = v_group_id; END IF;
END;
$$;

REVOKE ALL ON FUNCTION
  public.party_finder_eligible_group(UUID, TEXT), public.party_finder_listing_fields(public.party_finder_listings),
  public.list_party_finder_listings(), public.get_party_finder_listing(UUID), public.my_party_finder_groups(),
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.close_party_finder_listing(UUID), public.apply_to_party_finder_listing(UUID, TEXT),
  public.my_party_finder_applications(), public.decide_party_finder_application(UUID, TEXT),
  public.report_party_finder_listing(UUID, TEXT), public.moderate_party_finder_listing(UUID, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_party_finder_listings(), public.get_party_finder_listing(UUID)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_party_finder_groups(),
  public.publish_party_finder_listing(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.close_party_finder_listing(UUID), public.apply_to_party_finder_listing(UUID, TEXT),
  public.my_party_finder_applications(), public.decide_party_finder_application(UUID, TEXT),
  public.report_party_finder_listing(UUID, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_party_finder_listing(UUID, BOOLEAN) TO service_role;
