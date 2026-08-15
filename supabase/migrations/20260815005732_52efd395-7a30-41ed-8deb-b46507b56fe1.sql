CREATE OR REPLACE FUNCTION public.access_parity_probe()
RETURNS TABLE(kind text, user_id uuid, patient_id uuid, module text, action text, resource text, granted boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT 'project'::text, u.id, pt.id, NULL::text, NULL::text, NULL::text,
         public.can_access_patient(u.id, pt.id)
  FROM auth.users u CROSS JOIN public.patients pt
  UNION ALL
  SELECT 'permission'::text, u.id, NULL::uuid, p.module, p.action, coalesce(p.resource,''),
         public.has_permission(u.id, p.module, p.action, p.resource)
  FROM auth.users u CROSS JOIN public.permissions p
$$;

REVOKE ALL ON FUNCTION public.access_parity_probe() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.access_parity_probe() TO supabase_read_only_user;
GRANT EXECUTE ON FUNCTION public.access_parity_probe() TO service_role;