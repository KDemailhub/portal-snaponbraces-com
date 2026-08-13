-- profiles_public bypassed RLS (SECURITY DEFINER view). Switch it to the
-- caller's permissions and add the directory-read policy that the view was
-- effectively granting already, so behaviour is unchanged.
ALTER VIEW public.profiles_public SET (security_invoker = true);

CREATE POLICY "Authenticated can read staff directory"
ON public.profiles
FOR SELECT
TO authenticated
USING (true);