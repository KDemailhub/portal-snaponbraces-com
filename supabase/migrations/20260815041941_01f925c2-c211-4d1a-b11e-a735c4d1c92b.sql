-- Step 1: org-owner gate. The three overview helpers were platform-admin only.
-- An org owner/admin may now read their OWN organisation, nothing else.
CREATE OR REPLACE FUNCTION public.org_lead_of(_user uuid, _org uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_role(_user, 'admin')
      OR COALESCE(public.org_role_of(_user, _org) IN ('owner','admin'), false)
$$;

REVOKE ALL ON FUNCTION public.org_lead_of(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_lead_of(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.org_people_overview(_org uuid)
 RETURNS TABLE(user_id uuid, display_name text, email text, global_role text, org_role text, is_primary boolean, linked_via text, linked_entity_name text, projects_visible integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.org_lead_of(auth.uid(), _org) THEN
    RAISE EXCEPTION 'not permitted: organisation owner, admin or platform admin only';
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
           WHERE pt.archived_at IS NULL
             AND public.can_access_patient(eu.user_id, pt.id)) AS projects_visible
    FROM public.entity_users eu
    LEFT JOIN public.organisations o ON o.id = eu.entity_id
    LEFT JOIN public.settings_entities se ON se.id = eu.entity_id
    LEFT JOIN public.profiles p ON p.user_id = eu.user_id
   WHERE eu.user_id IS NOT NULL
     AND eu.removed_at IS NULL
     AND (o.id = _org OR se.org_id = _org OR eu.org_id = _org)
   ORDER BY COALESCE(p.display_name, p.email, eu.user_id::text);
END;
$function$;

CREATE OR REPLACE FUNCTION public.org_assignment_overview(_org uuid)
 RETURNS TABLE(assignment_id uuid, user_id uuid, display_name text, email text, assignment_type text, assignment_value text, assignment_entity_id uuid, entity_name text, entity_org_id uuid, expires_at timestamptz, resolves_to_entity boolean, projects_granted integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.org_lead_of(auth.uid(), _org) THEN
    RAISE EXCEPTION 'not permitted: organisation owner, admin or platform admin only';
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
         (ua.assignment_entity_id IS NOT NULL) AS resolves_to_entity,
         (SELECT count(*)::int FROM public.patients pt
           WHERE pt.archived_at IS NULL
             AND public.can_access_patient(ua.user_id, pt.id)) AS projects_granted
    FROM public.user_assignments ua
    LEFT JOIN public.settings_entities se ON se.id = ua.assignment_entity_id
    LEFT JOIN public.profiles p ON p.user_id = ua.user_id
   WHERE ua.user_id IN (
           SELECT eu.user_id FROM public.entity_users eu
             LEFT JOIN public.settings_entities s2 ON s2.id = eu.entity_id
            WHERE eu.removed_at IS NULL
              AND (eu.org_id = _org OR s2.org_id = _org OR eu.entity_id = _org)
         )
   ORDER BY COALESCE(p.display_name, p.email, ua.user_id::text);
END;
$function$;

DO $$
DECLARE v_src text;
BEGIN
  SELECT prosrc INTO v_src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname='public' AND p.proname='provision_reconcile_overview' LIMIT 1;
  IF v_src IS NOT NULL AND v_src LIKE '%admin only%' THEN
    EXECUTE replace(
      pg_get_functiondef((SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                           WHERE n.nspname='public' AND p.proname='provision_reconcile_overview' LIMIT 1)),
      'IF NOT public.has_role(auth.uid(), ''admin'') THEN
    RAISE EXCEPTION ''admin only'';',
      'IF NOT public.org_lead_of(auth.uid(), _org) THEN
    RAISE EXCEPTION ''not permitted: organisation owner, admin or platform admin only'';'
    );
  END IF;
END $$;