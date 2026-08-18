SELECT public.access_parity_take('pre_crm_scoping');

CREATE OR REPLACE FUNCTION public.can_read_entity(_user uuid, _entity uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT _user IS NOT NULL AND _entity IS NOT NULL AND (
    public.has_role(_user, 'admin')
    -- direct membership of the record
    OR EXISTS (
      SELECT 1 FROM public.entity_users eu
      WHERE eu.user_id = _user AND eu.entity_id = _entity AND eu.removed_at IS NULL
    )
    -- explicit assignment to the record (FK only; zero rows rely on text today)
    OR EXISTS (
      SELECT 1 FROM public.user_assignments ua
      WHERE ua.user_id = _user
        AND ua.assignment_entity_id = _entity
        AND (ua.expires_at IS NULL OR ua.expires_at > now())
    )
    -- Circle-derived: record is a circle resource, or the circle's source record
    OR EXISTS (
      SELECT 1 FROM public.circle_resources cr
      JOIN public.circles c ON c.id = cr.circle_id AND COALESCE(c.is_deleted, false) = false
      WHERE cr.resource_type = 'entity' AND cr.resource_id = _entity
        AND public.circle_has_member(c.id, _user)
    )
    OR EXISTS (
      SELECT 1 FROM public.circles c
      WHERE c.source_entity_id = _entity AND COALESCE(c.is_deleted, false) = false
        AND public.circle_has_member(c.id, _user)
    )
    -- same organisation as one of the viewer's live memberships
    OR EXISTS (
      SELECT 1
      FROM public.settings_entities se
      JOIN public.entity_users eu
        ON eu.user_id = _user AND eu.removed_at IS NULL
      JOIN public.settings_entities mine ON mine.id = eu.entity_id
      WHERE se.id = _entity
        AND se.org_id IS NOT NULL
        AND mine.org_id = se.org_id
    )
  )
$$;

REVOKE ALL ON FUNCTION public.can_read_entity(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_entity(uuid, uuid) TO authenticated, service_role;