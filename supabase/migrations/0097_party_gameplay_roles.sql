ALTER TABLE public.group_members ADD COLUMN gameplay_role TEXT
  CHECK (gameplay_role IS NULL OR (
    char_length(gameplay_role) BETWEEN 1 AND 40
    AND gameplay_role = regexp_replace(gameplay_role, '^[[:space:]]+|[[:space:]]+$', '', 'g')
  ));

-- Keep the existing bootstrap insert and admin workspace-permission update.
-- Only the dedicated RPC may write the new gameplay label on behalf of a client.
REVOKE INSERT, UPDATE ON public.group_members FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, group_id, user_id, role, joined_at), UPDATE (role) ON public.group_members TO authenticated;

CREATE FUNCTION public.set_party_gameplay_role(p_group_id UUID, p_member_id UUID, p_gameplay_role TEXT)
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
  WHERE g.id = p_group_id
    AND NOT g.is_solo AND g.deleted_at IS NULL
    AND gm.group_id = g.id AND gm.user_id = p_member_id
    AND v_caller IS NOT NULL AND (gm.user_id = v_caller OR public.is_group_admin(g.id));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gameplay role cannot be changed for this member' USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;

REVOKE ALL ON FUNCTION public.set_party_gameplay_role(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_party_gameplay_role(UUID, UUID, TEXT) TO authenticated;
