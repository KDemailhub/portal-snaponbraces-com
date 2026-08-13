-- READ-ONLY reporting for the Organisation screen. STABLE, no writes anywhere.
CREATE OR REPLACE FUNCTION public.org_people_overview(_org uuid)
RETURNS TABLE(
  user_id uuid,
  display_name text,
  email text,
  global_role text,
  org_role text,
  is_primary boolean,
  linked_via text,
  linked_entity_name text,
  projects_visible integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  RETURN QUERY
  SELECT eu.user_id,
         p.display_name,
         p.email,
         (SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = eu.user_id LIMIT 1) AS global_role,
         eu.role AS org_role,
         eu.is_primary,
         CASE WHEN o.id IS NOT NULL THEN 'organisation' ELSE COALESCE(se.entity_type, 'record') END AS linked_via,
         COALESCE(o.name, se.entity_name) AS linked_entity_name,
         (SELECT count(*)::int FROM public.patients pt
           WHERE pt.is_deleted IS NOT TRUE
             AND public.can_access_patient(eu.user_id, pt.id)) AS projects_visible
    FROM public.entity_users eu
    LEFT JOIN public.organisations o ON o.id = eu.entity_id
    LEFT JOIN public.settings_entities se ON se.id = eu.entity_id
    LEFT JOIN public.profiles p ON p.user_id = eu.user_id
   WHERE eu.user_id IS NOT NULL
     AND (o.id = _org OR se.org_id = _org)
   ORDER BY COALESCE(p.display_name, p.email, eu.user_id::text);
END;
$$;

CREATE OR REPLACE FUNCTION public.org_assignment_overview(_org uuid)
RETURNS TABLE(
  assignment_id uuid,
  user_id uuid,
  display_name text,
  email text,
  assignment_type text,
  assignment_value text,
  assignment_entity_id uuid,
  entity_name text,
  entity_org_id uuid,
  expires_at timestamptz,
  resolves_to_entity boolean,
  projects_granted integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  RETURN QUERY
  SELECT ua.id,
         ua.user_id,
         p.display_name,
         p.email,
         ua.assignment_type,
         ua.assignment_value,
         ua.assignment_entity_id,
         se.entity_name,
         se.org_id,
         ua.expires_at,
         (ua.assignment_entity_id IS NOT NULL AND se.id IS NOT NULL) AS resolves_to_entity,
         (SELECT count(*)::int FROM public.patients pt
           WHERE pt.is_deleted IS NOT TRUE
             AND (ua.expires_at IS NULL OR ua.expires_at > now())
             AND (
               (ua.assignment_entity_id IS NOT NULL AND (
                    (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = pt.clinic_id)
                 OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = pt.lab_id)
                 OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = pt.company_id)
                 OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = pt.doctor_id)
               ))
               OR (ua.assignment_type = 'patient' AND ua.assignment_value = pt.id::text)
               OR (public.identity_name_fallback_enabled() AND (
                    (ua.assignment_type = 'clinic'  AND ua.assignment_value = pt.clinic_name)
                 OR (ua.assignment_type = 'lab'     AND ua.assignment_value = pt.lab_name)
                 OR (ua.assignment_type = 'company' AND ua.assignment_value = pt.company_name)
                 OR (ua.assignment_type = 'doctor'  AND ua.assignment_value = pt.doctor_name)
               ))
             )) AS projects_granted
    FROM public.user_assignments ua
    LEFT JOIN public.settings_entities se ON se.id = ua.assignment_entity_id
    LEFT JOIN public.profiles p ON p.user_id = ua.user_id
   WHERE se.org_id = _org
      OR se.org_id IS NULL
      OR ua.assignment_entity_id IS NULL
   ORDER BY ua.assignment_type, ua.assignment_value;
END;
$$;

REVOKE ALL ON FUNCTION public.org_people_overview(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.org_assignment_overview(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.org_people_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_assignment_overview(uuid) TO authenticated;