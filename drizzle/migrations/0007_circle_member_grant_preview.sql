-- Read-only: "adding this member to this Circle makes N more projects visible
-- to M people". Uses access_edges, the same source as the page guard.
CREATE OR REPLACE FUNCTION public.circle_member_grant_preview(
  _circle uuid, _member_type text, _member_id uuid
) RETURNS TABLE(projects integer, people integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH src AS (
    SELECT c.source_entity_id AS eid FROM public.circles c
     WHERE c.id = _circle AND c.is_deleted = false
  ),
  targets AS (
    SELECT _member_id AS uid WHERE _member_type = 'user'
    UNION
    SELECT eu.user_id FROM public.entity_users eu
     WHERE _member_type = 'entity' AND eu.entity_id = _member_id AND eu.removed_at IS NULL
  ),
  scope AS (
    SELECT p.id FROM public.patients p, src
     WHERE p.archived_at IS NULL
       AND src.eid IS NOT NULL
       AND src.eid IN (p.clinic_id, p.doctor_id, p.lab_id, p.company_id)
  ),
  gained AS (
    SELECT s.id, t.uid
      FROM scope s CROSS JOIN targets t
     WHERE NOT EXISTS (SELECT 1 FROM public.access_edges(s.id, t.uid))
  )
  SELECT count(DISTINCT id)::int, count(DISTINCT uid)::int FROM gained
$$;

REVOKE ALL ON FUNCTION public.circle_member_grant_preview(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.circle_member_grant_preview(uuid, text, uuid) TO authenticated;