DROP POLICY IF EXISTS "org_read_authenticated" ON public.organisations;
CREATE POLICY "org_read_own_or_internal" ON public.organisations
  FOR SELECT TO authenticated
  USING (
    public.ledger_is_internal()
    OR id = ANY (public.user_org_ids(auth.uid()))
  );