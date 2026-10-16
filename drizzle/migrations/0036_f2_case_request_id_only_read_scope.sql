ALTER POLICY "Users can read accessible case requests" ON public.case_requests TO authenticated USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  OR EXISTS (
    SELECT 1 FROM public.user_assignments ua
    JOIN public.settings_entities ae ON ae.id = ua.assignment_entity_id AND ae.is_deleted IS NOT TRUE
    WHERE ua.user_id = auth.uid()
      AND (ua.expires_at IS NULL OR ua.expires_at > now())
      AND ((ua.assignment_type = 'clinic' AND ae.entity_type = 'clinic' AND ua.assignment_entity_id = case_requests.clinic_id)
        OR (ua.assignment_type = 'doctor' AND ae.entity_type = 'doctor' AND ua.assignment_entity_id = case_requests.doctor_id)
        OR (ua.assignment_type = 'lab' AND ae.entity_type = 'lab' AND ua.assignment_entity_id = case_requests.lab_id))
  )
);
ALTER POLICY "Staff can read scoped case requests" ON public.case_requests TO authenticated USING (
  (public.has_role(auth.uid(), 'customer_agent') OR public.has_role(auth.uid(), 'sales') OR public.has_role(auth.uid(), 'coordinator'))
  AND (user_id = auth.uid()
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
    OR (clinic_id IS NOT NULL AND public.can_read_entity(auth.uid(), clinic_id))
    OR (doctor_id IS NOT NULL AND public.can_read_entity(auth.uid(), doctor_id))
    OR (lab_id IS NOT NULL AND public.can_read_entity(auth.uid(), lab_id)))
);
COMMENT ON POLICY "Users can read accessible case requests" ON public.case_requests IS 'F2: tenant assignment scope uses active typed entity IDs only; names are display data. Ownership and linked-project access preserved.';
COMMENT ON POLICY "Staff can read scoped case requests" ON public.case_requests IS 'F2: scoped staff reads preserve explicit ID access; removed doctor/lab free-text fallback.';