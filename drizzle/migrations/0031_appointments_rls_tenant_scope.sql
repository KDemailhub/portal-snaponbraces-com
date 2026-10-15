DROP POLICY IF EXISTS "Provider read own appointments" ON public.appointments;
DROP POLICY IF EXISTS "Schedule appointments" ON public.appointments;
DROP POLICY IF EXISTS "Update appointments" ON public.appointments;
DROP POLICY IF EXISTS "Patient can request appointments" ON public.appointments;

CREATE POLICY "Provider read own appointments" ON public.appointments
  FOR SELECT TO authenticated
  USING (
    provider_id = auth.uid()
    OR ((public.has_role(auth.uid(),'coordinator') OR public.has_role(auth.uid(),'receptionist'))
        AND public.can_access_patient(auth.uid(), patient_id))
  );

CREATE POLICY "Schedule appointments" ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_access_patient(auth.uid(), patient_id)
    AND (provider_id = auth.uid()
         OR public.has_role(auth.uid(),'coordinator')
         OR public.has_role(auth.uid(),'receptionist'))
  );

CREATE POLICY "Update appointments" ON public.appointments
  FOR UPDATE TO authenticated
  USING (
    provider_id = auth.uid()
    OR ((public.has_role(auth.uid(),'coordinator') OR public.has_role(auth.uid(),'receptionist'))
        AND public.can_access_patient(auth.uid(), patient_id))
  )
  WITH CHECK (
    public.can_access_patient(auth.uid(), patient_id)
    AND (provider_id = auth.uid()
         OR public.has_role(auth.uid(),'coordinator')
         OR public.has_role(auth.uid(),'receptionist'))
  );

CREATE POLICY "Patient can request appointments" ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(),'patient')
    AND status = 'pending_confirmation'
    AND EXISTS (SELECT 1 FROM public.user_assignments ua
                WHERE ua.user_id = auth.uid()
                  AND ua.assignment_type = 'patient'
                  AND ua.assignment_value = appointments.patient_id::text
                  AND (ua.expires_at IS NULL OR ua.expires_at > now()))
  );