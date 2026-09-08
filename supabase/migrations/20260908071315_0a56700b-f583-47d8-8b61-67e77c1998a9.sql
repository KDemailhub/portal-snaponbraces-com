-- Service-side count: same definition as user_visible_project_count but callable
-- by backend code that has no auth.uid() (admin/service paths). Read-only.
CREATE OR REPLACE FUNCTION public.svc_visible_project_count(_user uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_role text; v_n integer;
BEGIN
  SELECT role::text INTO v_role FROM public.user_roles WHERE user_id = _user LIMIT 1;
  IF v_role = 'admin' THEN
    SELECT count(*)::int INTO v_n FROM public.patients WHERE archived_at IS NULL;
    RETURN v_n;
  END IF;
  SELECT count(*)::int INTO v_n
    FROM public.patients p
   WHERE p.archived_at IS NULL
     AND public.can_access_patient(_user, p.id);
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.svc_visible_project_count(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.svc_visible_project_count(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.svc_visible_project_count(uuid) TO service_role;

-- Report: everyone who is attached to a record/organisation but would see nothing.
CREATE OR REPLACE FUNCTION public.zero_access_people()
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  global_role text,
  attachments text[],
  visible_projects integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM public.organisations o WHERE public.org_lead_of(auth.uid(), o.id))
  THEN RAISE EXCEPTION 'Not permitted'; END IF;

  RETURN QUERY
  WITH people AS (
    SELECT DISTINCT ua.user_id FROM public.user_assignments ua
    UNION
    SELECT DISTINCT eu.user_id FROM public.entity_users eu WHERE eu.removed_at IS NULL
  ), counted AS (
    SELECT pe.user_id,
           (SELECT count(*)::int FROM public.patients p
             WHERE p.archived_at IS NULL AND public.can_access_patient(pe.user_id, p.id)) AS n
      FROM people pe
  )
  SELECT c.user_id,
         pr.email,
         pr.display_name,
         (SELECT r.role::text FROM public.user_roles r WHERE r.user_id = c.user_id LIMIT 1),
         COALESCE(
           (SELECT array_agg(a.assignment_type || ': ' || COALESCE(se.entity_name, a.assignment_value, '(unnamed)'))
              FROM public.user_assignments a
              LEFT JOIN public.settings_entities se ON se.id = a.assignment_entity_id
             WHERE a.user_id = c.user_id),
           ARRAY[]::text[]
         ),
         c.n
    FROM counted c
    LEFT JOIN public.profiles pr ON pr.user_id = c.user_id
   WHERE c.n = 0
     AND pr.user_id IS NOT NULL
     AND COALESCE((SELECT r.role::text FROM public.user_roles r WHERE r.user_id = c.user_id LIMIT 1), 'user') NOT IN ('admin')
   ORDER BY pr.email;
END;
$$;

REVOKE ALL ON FUNCTION public.zero_access_people() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.zero_access_people() TO authenticated, service_role;