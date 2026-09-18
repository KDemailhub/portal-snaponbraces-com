DROP POLICY IF EXISTS delegations_insert ON public.delegations;
CREATE POLICY delegations_insert ON public.delegations
  FOR INSERT TO authenticated
  WITH CHECK (
    assigned_by = auth.uid()
    AND (public.has_role(auth.uid(), 'admin') OR public.can_access_patient(auth.uid(), patient_id))
  );

DROP POLICY IF EXISTS delegations_select ON public.delegations;
CREATE POLICY delegations_select ON public.delegations
  FOR SELECT TO authenticated
  USING (
    assigned_by = auth.uid()
    OR assigned_to = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR public.can_access_patient(auth.uid(), patient_id)
  );