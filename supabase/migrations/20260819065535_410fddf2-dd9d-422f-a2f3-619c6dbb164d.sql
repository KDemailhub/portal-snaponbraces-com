-- Keep the deliberate trade-off, but without a SECURITY DEFINER *view*:
-- the exposure lives in one auditable definer function, and the view is a
-- plain security-invoker wrapper over it.
CREATE OR REPLACE FUNCTION public.resolve_profile_names()
RETURNS TABLE(user_id uuid, display_name text, thumbnail_url text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT p.user_id, p.display_name, p.thumbnail_url
    FROM public.profiles p
   WHERE auth.uid() IS NOT NULL
$function$;

REVOKE EXECUTE ON FUNCTION public.resolve_profile_names() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.resolve_profile_names() TO authenticated, service_role;

COMMENT ON FUNCTION public.resolve_profile_names() IS
  'Names-only actor resolution for signed-in users (display_name + thumbnail, never email/clinic/org). Deliberate decision: names must stay resolvable platform-wide so history, audit and mention surfaces never degrade to "Unknown"; directory enumeration and contact details remain scoped by can_read_profile().';

DROP VIEW IF EXISTS public.profiles_public;
CREATE VIEW public.profiles_public
  WITH (security_invoker = true) AS
  SELECT user_id, display_name, thumbnail_url
  FROM public.resolve_profile_names();
GRANT SELECT ON public.profiles_public TO authenticated, service_role;

COMMENT ON VIEW public.profiles_public IS
  'Name-resolution view: user_id, display_name, thumbnail_url only, backed by resolve_profile_names(). Contact details and directory enumeration are scoped on public.profiles via can_read_profile().';