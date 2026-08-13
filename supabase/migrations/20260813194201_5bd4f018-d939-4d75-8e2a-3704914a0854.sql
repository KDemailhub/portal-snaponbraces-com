-- Scope directory reads to staff rows only (self-access keeps its own policy)
DROP POLICY IF EXISTS "Authenticated can read staff directory" ON public.profiles;

CREATE POLICY "Authenticated can read staff directory"
ON public.profiles
FOR SELECT
TO authenticated
USING (is_internal = true);

-- Directory view without email
DROP VIEW IF EXISTS public.profiles_public;
CREATE VIEW public.profiles_public
WITH (security_invoker = true) AS
SELECT user_id, display_name, clinic_name, thumbnail_url, is_internal
FROM public.profiles;

REVOKE ALL ON public.profiles_public FROM anon;
GRANT SELECT ON public.profiles_public TO authenticated;
GRANT SELECT ON public.profiles_public TO service_role;

-- Admin-only view that includes email
DROP VIEW IF EXISTS public.profiles_directory_admin;
CREATE VIEW public.profiles_directory_admin
WITH (security_invoker = true) AS
SELECT user_id, display_name, email
FROM public.profiles
WHERE public.has_role(auth.uid(), 'admin');

REVOKE ALL ON public.profiles_directory_admin FROM anon;
GRANT SELECT ON public.profiles_directory_admin TO authenticated;
GRANT SELECT ON public.profiles_directory_admin TO service_role;