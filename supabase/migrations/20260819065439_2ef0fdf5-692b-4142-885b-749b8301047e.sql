-- 1. Scope the staff directory itself
DROP POLICY IF EXISTS "Authenticated can read staff directory" ON public.profiles;
CREATE POLICY "Scoped staff directory read"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.can_read_profile(auth.uid(), user_id));

-- 2. Keep actor-name resolution working platform-wide (names only, no contacts).
--    Deliberate trade-off: display names stay resolvable for every actor id so
--    history/audit/mention surfaces never degrade to "Unknown"; email, clinic
--    affiliation and the enumerable directory are scoped on the base table.
DROP VIEW IF EXISTS public.profiles_public;
CREATE VIEW public.profiles_public
  WITH (security_invoker = false) AS
  SELECT user_id, display_name, thumbnail_url
  FROM public.profiles;
GRANT SELECT ON public.profiles_public TO authenticated, service_role;

COMMENT ON VIEW public.profiles_public IS
  'Name-resolution view (SECURITY DEFINER by design): user_id, display_name, thumbnail_url only. Contact details and directory enumeration are scoped on public.profiles via can_read_profile().';

-- 3. Recipient picker can never be empty: readable profiles UNION reachable platform admins.
CREATE OR REPLACE FUNCTION public.list_message_recipients()
RETURNS TABLE(user_id uuid, display_name text, is_admin boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH me AS (SELECT auth.uid() AS uid)
  SELECT p.user_id,
         p.display_name,
         bool_or(a.user_id IS NOT NULL) AS is_admin
    FROM public.profiles p
    CROSS JOIN me
    LEFT JOIN public.user_roles a
      ON a.user_id = p.user_id AND a.role::text = 'admin'
   WHERE me.uid IS NOT NULL
     AND p.user_id <> me.uid
     AND (
       public.can_read_profile(me.uid, p.user_id)
       OR (a.user_id IS NOT NULL AND coalesce(p.email, '') NOT LIKE '%@inkd-test.local')
     )
   GROUP BY p.user_id, p.display_name
   ORDER BY p.display_name
$function$;

REVOKE EXECUTE ON FUNCTION public.list_message_recipients() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.list_message_recipients() TO authenticated, service_role;

SELECT * FROM public.access_parity_take('post_profile_scoping');