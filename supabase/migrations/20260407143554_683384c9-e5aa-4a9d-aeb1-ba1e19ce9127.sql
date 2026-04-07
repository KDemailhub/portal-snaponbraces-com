
-- Revert to permissive SELECT for profiles (needed for cross-user lookups)
DROP POLICY IF EXISTS "Users can read own or admin reads all" ON public.profiles;
CREATE POLICY "Users can read all profiles"
ON public.profiles FOR SELECT TO authenticated
USING (true);
