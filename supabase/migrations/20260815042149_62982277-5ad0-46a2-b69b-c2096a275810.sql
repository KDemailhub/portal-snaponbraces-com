CREATE OR REPLACE FUNCTION public.my_org_roles()
RETURNS TABLE(org_id uuid, org_name text, role text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT o.id, o.name, public.org_role_of(auth.uid(), o.id) AS role
    FROM public.organisations o
   WHERE auth.uid() IS NOT NULL
     AND public.org_role_of(auth.uid(), o.id) IS NOT NULL
   ORDER BY o.name
$$;

REVOKE ALL ON FUNCTION public.my_org_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_org_roles() TO authenticated, service_role;