SELECT * FROM public.access_parity_take('pre_profile_scoping');

CREATE OR REPLACE FUNCTION public.can_read_profile(_viewer uuid, _target uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT _viewer IS NOT NULL AND _target IS NOT NULL AND (
    -- own profile
    _viewer = _target
    -- platform admin sees the whole directory (deliberate exception)
    OR public.has_role(_viewer, 'admin')
    -- shares a live membership of the same entity record
    OR EXISTS (
      SELECT 1
      FROM public.entity_users a
      JOIN public.entity_users b ON b.entity_id = a.entity_id AND b.removed_at IS NULL
      WHERE a.user_id = _viewer AND a.removed_at IS NULL
        AND b.user_id = _target
    )
    -- members of entities that belong to the same organisation
    OR EXISTS (
      SELECT 1
      FROM public.entity_users a
      JOIN public.settings_entities ae ON ae.id = a.entity_id AND ae.org_id IS NOT NULL
      JOIN public.settings_entities be ON be.org_id = ae.org_id
      JOIN public.entity_users b ON b.entity_id = be.id AND b.removed_at IS NULL
      WHERE a.user_id = _viewer AND a.removed_at IS NULL
        AND b.user_id = _target
    )
    -- shares a Circle (direct user membership or via an entity membership)
    OR EXISTS (
      SELECT 1
      FROM public.circles c
      WHERE COALESCE(c.is_deleted, false) = false
        AND public.circle_has_member(c.id, _viewer)
        AND public.circle_has_member(c.id, _target)
    )
  )
$function$;

REVOKE EXECUTE ON FUNCTION public.can_read_profile(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_read_profile(uuid, uuid) TO authenticated, service_role;

COMMENT ON COLUMN public.profiles.is_internal IS
  'Classification only (internal staff vs external contact). NOT an access control since 2026-08-19 — directory visibility is decided by public.can_read_profile().';