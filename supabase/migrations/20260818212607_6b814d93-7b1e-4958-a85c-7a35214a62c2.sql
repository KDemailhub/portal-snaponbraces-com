CREATE OR REPLACE FUNCTION public.user_access_links(_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_links jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF _user <> auth.uid()
     AND public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM public.organisations o WHERE public.org_lead_of(auth.uid(), o.id))
  THEN RAISE EXCEPTION 'Not permitted to read access for another account'; END IF;

  SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object('kind', kind, 'name', name)), '[]'::jsonb)
    INTO v_links
  FROM (
    -- assignments: prefer the linked entity's real name, fall back to the stored value
    SELECT ua.assignment_type AS kind,
           COALESCE(se.entity_name, ua.assignment_value) AS name
      FROM public.user_assignments ua
      LEFT JOIN public.settings_entities se ON se.id = ua.assignment_entity_id
     WHERE ua.user_id = _user
       AND (ua.expires_at IS NULL OR ua.expires_at > now())
       AND ua.assignment_type <> 'patient'
    UNION ALL
    -- circles reached directly, or through an entity membership
    SELECT 'circle' AS kind, c.name AS name
      FROM public.circles c
      JOIN public.circle_members m ON m.circle_id = c.id
     WHERE c.is_deleted IS NOT TRUE
       AND (
            (m.member_type = 'user' AND m.member_id = _user)
         OR (m.member_type = 'entity' AND EXISTS (
              SELECT 1 FROM public.entity_users eu
               WHERE eu.user_id = _user AND eu.entity_id = m.member_id AND eu.removed_at IS NULL))
       )
  ) s
  WHERE name IS NOT NULL AND btrim(name) <> '';

  RETURN v_links;
END;
$$;

REVOKE ALL ON FUNCTION public.user_access_links(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_access_links(uuid) TO authenticated;