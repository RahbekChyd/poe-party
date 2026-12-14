-- Directory profiles share build details only. Keep the existing RPC columns
-- for older clients, but never return inventory, raw character or league data.
-- The private item helper from 0111 is game-independent and also strips IDs
-- and notes from socketed gems and jewels. Direct tree links can include
-- account and character context, so only retain official tree paths.
CREATE FUNCTION public.project_public_poe1_atlas(p_tree JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'url', substring(p_tree->>'url' FROM
      '^(https://(www\.)?pathofexile\.com/(fullscreen-)?atlas-skill-tree/[A-Za-z0-9._/=-]+)([?#]|$)'),
    'league', CASE WHEN jsonb_typeof(p_tree->'league') = 'string' THEN p_tree->'league' END,
    'hashes', coalesce((
      SELECT jsonb_agg(node.value ORDER BY node.position)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p_tree->'hashes') = 'array' THEN p_tree->'hashes' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS node(value, position)
      WHERE jsonb_typeof(node.value) = 'number' AND node.value::text ~ '^[0-9]+$'
        AND node.value <= '65535'::jsonb
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.project_public_poe1_atlas(JSONB) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.project_public_passives(p_tree JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'url', substring(p_tree->>'url' FROM
      '^(https://(www\.)?pathofexile\.com/(fullscreen-)?passive-skill-tree/[A-Za-z0-9._/=-]+)([?#]|$)'),
    'version', CASE WHEN jsonb_typeof(p_tree->'version') = 'string' THEN p_tree->'version' END,
    'classId', CASE WHEN jsonb_typeof(p_tree->'classId') = 'number' THEN p_tree->'classId' END,
    'ascendancyId', CASE WHEN jsonb_typeof(p_tree->'ascendancyId') = 'number' THEN p_tree->'ascendancyId' END,
    'alternateAscendancy', CASE WHEN jsonb_typeof(p_tree->'alternateAscendancy') = 'string'
      THEN p_tree->'alternateAscendancy' END,
    'hashes', CASE WHEN jsonb_typeof(p_tree->'hashes') = 'array'
      THEN jsonb_path_query_array(p_tree, '$.hashes[*] ? (@.type() == "number")') END,
    'hashesEx', CASE WHEN jsonb_typeof(p_tree->'hashesEx') = 'array'
      THEN jsonb_path_query_array(p_tree, '$.hashesEx[*] ? (@.type() == "number")') END,
    'masteryEffects', CASE WHEN jsonb_typeof(p_tree->'masteryEffects') = 'array'
      THEN jsonb_path_query_array(p_tree, '$.masteryEffects[*] ? (@.type() == "number")') END,
    'specialisations', CASE WHEN jsonb_typeof(p_tree->'specialisations') = 'object' THEN (
      SELECT jsonb_object_agg(name, jsonb_path_query_array(nodes, '$[*] ? (@.type() == "number")'))
      FROM jsonb_each(p_tree->'specialisations') AS allocation(name, nodes)
      WHERE name IN ('set1', 'set2', 'set3') AND jsonb_typeof(nodes) = 'array'
    ) END,
    'jewelData', CASE WHEN jsonb_typeof(p_tree->'jewelData') = 'array' THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'socketIndex', CASE WHEN jsonb_typeof(j->'socketIndex') = 'number' THEN j->'socketIndex' END,
        'type', CASE WHEN jsonb_typeof(j->'type') = 'string' THEN j->'type' END,
        'radius', CASE WHEN jsonb_typeof(j->'radius') = 'number' THEN j->'radius' END,
        'radiusMin', CASE WHEN jsonb_typeof(j->'radiusMin') = 'number' THEN j->'radiusMin' END,
        'radiusVisual', CASE WHEN jsonb_typeof(j->'radiusVisual') = 'string' THEN j->'radiusVisual' END,
        'subgraphNodeIds', jsonb_path_query_array(j, '$.subgraphNodeIds[*] ? (@.type() == "number")'),
        'subgraphGroupIds', jsonb_path_query_array(j, '$.subgraphGroupIds[*] ? (@.type() == "number")')
      ) ORDER BY position)
      FROM jsonb_array_elements(p_tree->'jewelData') WITH ORDINALITY AS jewels(j, position)
      WHERE jsonb_typeof(j) = 'object'
    ), '[]'::jsonb) END
  ));
$$;

REVOKE ALL ON FUNCTION public.project_public_passives(JSONB) FROM PUBLIC, anon, authenticated;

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
    public.project_public_poe2_items(cps.gear),
    '[]'::jsonb AS inventory,
    public.project_public_poe2_items(cps.jewels),
    public.project_public_passives(cps.passive_tree),
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE public.project_public_poe1_atlas(cps.atlas_tree) END,
    '{}'::jsonb AS raw_character,
    '{}'::jsonb AS raw_league_account,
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
    public.project_public_poe2_items(cpds.gear),
    '[]'::jsonb AS inventory,
    public.project_public_poe2_items(cpds.jewels),
    public.project_public_passives(cpds.passive_tree),
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE public.project_public_poe1_atlas(cpds.atlas_tree) END,
    '{}'::jsonb AS raw_character,
    '{}'::jsonb AS raw_league_account,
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
    public.project_public_poe2_items(cps.gear),
    '[]'::jsonb AS inventory,
    public.project_public_poe2_items(cps.jewels),
    public.project_public_passives(cps.passive_tree),
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE public.project_public_poe1_atlas(cps.atlas_tree) END,
    '{}'::jsonb AS raw_character,
    '{}'::jsonb AS raw_league_account,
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
    public.project_public_poe2_items(cpds.gear),
    '[]'::jsonb AS inventory,
    public.project_public_poe2_items(cpds.jewels),
    public.project_public_passives(cpds.passive_tree),
    CASE WHEN source.is_poe2 THEN '{}'::jsonb ELSE public.project_public_poe1_atlas(cpds.atlas_tree) END,
    '{}'::jsonb AS raw_character,
    '{}'::jsonb AS raw_league_account,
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

-- The build-only preview also backs get_public_build_profile. Keep its original
-- item shape while protecting the same passive tree links.
CREATE OR REPLACE FUNCTION public.get_public_build_profile_preview(p_profile_id UUID)
RETURNS TABLE (
  profile_id UUID,
  group_id UUID,
  group_name TEXT,
  group_game TEXT,
  group_league TEXT,
  owner_name TEXT,
  character_name TEXT,
  class TEXT,
  ascendancy_class INTEGER,
  level INTEGER,
  gear JSONB,
  jewels JSONB,
  passive_tree JSONB,
  last_synced_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    profile.id,
    profile.group_id,
    g.name,
    g.game,
    g.league,
    COALESCE(u.display_name, u.poe_account_name, 'Unknown'),
    profile.character_name,
    profile.class,
    profile.ascendancy_class,
    profile.level,
    COALESCE((
      SELECT jsonb_agg(
        (item.value - 'id' - 'note' - 'socketedItems')
        || CASE
          WHEN jsonb_typeof(item.value -> 'socketedItems') = 'array' THEN
            jsonb_build_object(
              'socketedItems',
              COALESCE((
                SELECT jsonb_agg(socketed.value - 'id' - 'note')
                FROM jsonb_array_elements(item.value -> 'socketedItems') socketed(value)
              ), '[]'::jsonb)
            )
          ELSE '{}'::jsonb
        END
      )
      FROM jsonb_array_elements(profile.gear) item(value)
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(
        (item.value - 'id' - 'note' - 'socketedItems')
        || CASE
          WHEN jsonb_typeof(item.value -> 'socketedItems') = 'array' THEN
            jsonb_build_object(
              'socketedItems',
              COALESCE((
                SELECT jsonb_agg(socketed.value - 'id' - 'note')
                FROM jsonb_array_elements(item.value -> 'socketedItems') socketed(value)
              ), '[]'::jsonb)
            )
          ELSE '{}'::jsonb
        END
      )
      FROM jsonb_array_elements(profile.jewels) item(value)
    ), '[]'::jsonb),
    public.project_public_passives(profile.passive_tree),
    profile.last_synced_at
  FROM public.character_profile_snapshots profile
  JOIN public.groups g ON g.id = profile.group_id
  JOIN public.users u ON u.id = profile.user_id
  WHERE profile.id = p_profile_id
    AND profile.visibility = 'public'
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_build_profile_preview(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_build_profile_preview(UUID) TO anon, authenticated, service_role;
