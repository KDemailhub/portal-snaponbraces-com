CREATE OR REPLACE FUNCTION public.user_visible_project_count(_user uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_role text; v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF _user <> auth.uid()
     AND public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM public.organisations o WHERE public.org_lead_of(auth.uid(), o.id))
  THEN RAISE EXCEPTION 'Not permitted to read access for another account'; END IF;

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

REVOKE ALL ON FUNCTION public.user_visible_project_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_visible_project_count(uuid) TO authenticated;