DROP VIEW IF EXISTS public.public_profiles;
DROP VIEW IF EXISTS public.profiles_public;

CREATE VIEW public.profiles_public
WITH (security_invoker = off) AS
SELECT user_id, display_name, clinic_name, email, thumbnail_url, is_internal
FROM public.profiles;

REVOKE ALL ON public.profiles_public FROM anon;
GRANT SELECT ON public.profiles_public TO authenticated;
GRANT SELECT ON public.profiles_public TO service_role;