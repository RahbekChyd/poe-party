-- Keep the existing public profile RPCs and limit the PoE2 payload to the shared build.
CREATE FUNCTION public.project_public_poe2_items(p_items JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(
    (item.value - 'id' - 'note' - 'socketedItems') || jsonb_build_object(
      'socketedItems', coalesce((
        SELECT jsonb_agg(socketed.value - 'id' - 'note' ORDER BY socketed.position)
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(item.value -> 'socketedItems') = 'array'
            THEN item.value -> 'socketedItems' ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS socketed(value, position)
        WHERE jsonb_typeof(socketed.value) = 'object'
      ), '[]'::jsonb)
    ) ORDER BY item.position
  ), '[]'::jsonb)
  FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS item(value, position)
  WHERE jsonb_typeof(item.value) = 'object';
$$;

REVOKE ALL ON FUNCTION public.project_public_poe2_items(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_character_detail(
  p_viewer_group_id UUID,
  p_profile_id UUID
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  group_id UUID,
  group_name TEXT,
  owner_name TEXT,
  character_id UUID,
  character_name TEXT,
  league TEXT,
  class TEXT,
  ascendancy_class INTEGER,
  level INTEGER,
  visibility TEXT,
  gear JSONB,
  inventory JSONB,
  jewels JSONB,
  passive_tree JSONB,
  atlas_tree JSONB,
  raw_character JSONB,
  raw_league_account JSONB,
  last_synced_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH viewer_group AS (
    SELECT g.id, g.game, g.league
    FROM public.groups g
    WHERE g.id = p_viewer_group_id
      AND public.is_group_member(g.id)
  )
  SELECT
    cps.id,
    cps.user_id,
    cps.group_id,
    g.name AS group_name,
    COALESCE(u.display_name, u.poe_account_name, 'Unknown') AS owner_name,
    cps.character_id,
    cps.character_name,
    cps.league,
    cps.class,
    cps.ascendancy_class,
    cps.level,
    cps.visibility,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cps.gear) ELSE cps.gear END,
    CASE WHEN source.is_poe2 THEN '[]'::jsonb ELSE cps.inventory END,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cps.jewels) ELSE cps.jewels END,
    cps.passive_tree,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.atlas_tree END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.raw_character END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.raw_league_account END,
    cps.last_synced_at
  FROM viewer_group vg
  JOIN public.character_profile_snapshots cps
    ON cps.id = p_profile_id
   AND cps.visibility = 'public'
  JOIN public.groups g
    ON g.id = cps.group_id
   AND g.league = vg.league
   AND g.game = vg.game
  JOIN public.users u
    ON u.id = cps.user_id
  CROSS JOIN LATERAL (
    SELECT g.game = 'poe2'
      OR cps.raw_character->>'realm' = 'poe2'
      OR cps.raw_character ? 'skills'
      OR cps.passive_tree ? 'specialisations' AS is_poe2
  ) source
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_public_character_daily_snapshot_detail(
  p_viewer_group_id UUID,
  p_profile_id UUID,
  p_daily_snapshot_id UUID
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  group_id UUID,
  group_name TEXT,
  owner_name TEXT,
  character_id UUID,
  character_name TEXT,
  league TEXT,
  class TEXT,
  ascendancy_class INTEGER,
  level INTEGER,
  visibility TEXT,
  gear JSONB,
  inventory JSONB,
  jewels JSONB,
  passive_tree JSONB,
  atlas_tree JSONB,
  raw_character JSONB,
  raw_league_account JSONB,
  last_synced_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH viewer_group AS (
    SELECT g.id, g.game, g.league
    FROM public.groups g
    WHERE g.id = p_viewer_group_id
      AND public.is_group_member(g.id)
  )
  SELECT
    cpds.id,
    cpds.user_id,
    cpds.group_id,
    g.name AS group_name,
    COALESCE(u.display_name, u.poe_account_name, 'Unknown') AS owner_name,
    cpds.character_id,
    cpds.character_name,
    cpds.league,
    cpds.class,
    cpds.ascendancy_class,
    cpds.level,
    cpds.visibility,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cpds.gear) ELSE cpds.gear END,
    CASE WHEN source.is_poe2 THEN '[]'::jsonb ELSE cpds.inventory END,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cpds.jewels) ELSE cpds.jewels END,
    cpds.passive_tree,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.atlas_tree END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.raw_character END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.raw_league_account END,
    cpds.last_synced_at
  FROM viewer_group vg
  JOIN public.character_profile_snapshots cps
    ON cps.id = p_profile_id
   AND cps.visibility = 'public'
   AND cps.character_id IS NOT NULL
  JOIN public.groups g
    ON g.id = cps.group_id
   AND g.league = vg.league
   AND g.game = vg.game
  JOIN public.character_profile_daily_snapshots cpds
    ON cpds.id = p_daily_snapshot_id
   AND cpds.profile_id = cps.id
   AND cpds.character_id = cps.character_id
   AND cpds.visibility = 'public'
  JOIN public.users u
    ON u.id = cpds.user_id
  CROSS JOIN LATERAL (
    SELECT g.game = 'poe2'
      OR cpds.raw_character->>'realm' = 'poe2'
      OR cpds.raw_character ? 'skills'
      OR cpds.passive_tree ? 'specialisations' AS is_poe2
  ) source
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_public_character_detail_preview(p_profile_id UUID)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  group_id UUID,
  group_name TEXT,
  group_game TEXT,
  owner_name TEXT,
  character_id UUID,
  character_name TEXT,
  league TEXT,
  class TEXT,
  ascendancy_class INTEGER,
  level INTEGER,
  visibility TEXT,
  gear JSONB,
  inventory JSONB,
  jewels JSONB,
  passive_tree JSONB,
  atlas_tree JSONB,
  raw_character JSONB,
  raw_league_account JSONB,
  last_synced_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    cps.id,
    cps.user_id,
    cps.group_id,
    g.name AS group_name,
    g.game AS group_game,
    COALESCE(u.display_name, u.poe_account_name, 'Unknown') AS owner_name,
    cps.character_id,
    cps.character_name,
    cps.league,
    cps.class,
    cps.ascendancy_class,
    cps.level,
    cps.visibility,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cps.gear) ELSE cps.gear END,
    CASE WHEN source.is_poe2 THEN '[]'::jsonb ELSE cps.inventory END,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cps.jewels) ELSE cps.jewels END,
    cps.passive_tree,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.atlas_tree END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.raw_character END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cps.raw_league_account END,
    cps.last_synced_at
  FROM public.character_profile_snapshots cps
  JOIN public.groups g
    ON g.id = cps.group_id
  JOIN public.users u
    ON u.id = cps.user_id
  CROSS JOIN LATERAL (
    SELECT g.game = 'poe2'
      OR cps.raw_character->>'realm' = 'poe2'
      OR cps.raw_character ? 'skills'
      OR cps.passive_tree ? 'specialisations' AS is_poe2
  ) source
  WHERE cps.id = p_profile_id
    AND cps.visibility = 'public'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_public_character_daily_snapshot_detail_preview(
  p_profile_id UUID,
  p_daily_snapshot_id UUID
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  group_id UUID,
  group_name TEXT,
  group_game TEXT,
  owner_name TEXT,
  character_id UUID,
  character_name TEXT,
  league TEXT,
  class TEXT,
  ascendancy_class INTEGER,
  level INTEGER,
  visibility TEXT,
  gear JSONB,
  inventory JSONB,
  jewels JSONB,
  passive_tree JSONB,
  atlas_tree JSONB,
  raw_character JSONB,
  raw_league_account JSONB,
  last_synced_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    cpds.id,
    cpds.user_id,
    cpds.group_id,
    g.name AS group_name,
    g.game AS group_game,
    COALESCE(u.display_name, u.poe_account_name, 'Unknown') AS owner_name,
    cpds.character_id,
    cpds.character_name,
    cpds.league,
    cpds.class,
    cpds.ascendancy_class,
    cpds.level,
    cpds.visibility,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cpds.gear) ELSE cpds.gear END,
    CASE WHEN source.is_poe2 THEN '[]'::jsonb ELSE cpds.inventory END,
    CASE WHEN source.is_poe2 THEN public.project_public_poe2_items(cpds.jewels) ELSE cpds.jewels END,
    cpds.passive_tree,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.atlas_tree END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.raw_character END,
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE cpds.raw_league_account END,
    cpds.last_synced_at
  FROM public.character_profile_snapshots cps
  JOIN public.groups g
    ON g.id = cps.group_id
  JOIN public.character_profile_daily_snapshots cpds
    ON cpds.id = p_daily_snapshot_id
   AND cpds.profile_id = cps.id
   AND cpds.character_id = cps.character_id
   AND cpds.visibility = 'public'
  JOIN public.users u
    ON u.id = cpds.user_id
  CROSS JOIN LATERAL (
    SELECT g.game = 'poe2'
      OR cpds.raw_character->>'realm' = 'poe2'
      OR cpds.raw_character ? 'skills'
      OR cpds.passive_tree ? 'specialisations' AS is_poe2
  ) source
  WHERE cps.id = p_profile_id
    AND cps.visibility = 'public'
    AND cps.character_id IS NOT NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION
  public.get_public_character_detail(UUID, UUID),
  public.get_public_character_daily_snapshot_detail(UUID, UUID, UUID),
  public.get_public_character_detail_preview(UUID),
  public.get_public_character_daily_snapshot_detail_preview(UUID, UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.get_public_character_detail(UUID, UUID),
  public.get_public_character_daily_snapshot_detail(UUID, UUID, UUID)
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.get_public_character_detail_preview(UUID),
  public.get_public_character_daily_snapshot_detail_preview(UUID, UUID)
TO anon, authenticated;
