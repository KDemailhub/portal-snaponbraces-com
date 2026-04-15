
-- 1. Drop duplicate permissive storage policies that bypass ownership checks
DROP POLICY IF EXISTS "Authenticated users can upload" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete own files" ON storage.objects;

-- 2. Restrict profiles SELECT: replace open policy with scoped ones
DROP POLICY IF EXISTS "Users can read all profiles" ON public.profiles;

CREATE POLICY "Users can read own profile"
ON public.profiles FOR SELECT
TO authenticated
USING (user_id = auth.uid());

CREATE POLICY "Admin can read all profiles"
ON public.profiles FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Create a public view for display_name lookups (no email/password_hint exposed)
CREATE OR REPLACE VIEW public.profiles_public
WITH (security_invoker = on)
AS SELECT user_id, display_name FROM public.profiles;

-- Allow authenticated users to read the public view
GRANT SELECT ON public.profiles_public TO authenticated;

-- 3. Fix notification INSERT: allow any authenticated user to insert (user_id = recipient)
DROP POLICY IF EXISTS "Authenticated can insert notifications" ON public.notifications;

CREATE POLICY "Authenticated can insert notifications"
ON public.notifications FOR INSERT
TO authenticated
WITH CHECK (true);

-- 4. Add staff read access to case_requests
CREATE POLICY "Staff can read case requests"
ON public.case_requests FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'customer_agent')
  OR public.has_role(auth.uid(), 'sales')
  OR public.has_role(auth.uid(), 'coordinator')
);
