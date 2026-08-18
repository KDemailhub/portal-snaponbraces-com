DROP POLICY IF EXISTS "Authenticated can read entities" ON public.settings_entities;
CREATE POLICY "Scoped read of entities" ON public.settings_entities
  FOR SELECT TO authenticated
  USING (public.can_read_entity(auth.uid(), id));

DROP POLICY IF EXISTS "Staff can read case requests" ON public.case_requests;
CREATE POLICY "Staff can read scoped case requests" ON public.case_requests
  FOR SELECT TO authenticated
  USING (
    (public.has_role(auth.uid(), 'customer_agent')
     OR public.has_role(auth.uid(), 'sales')
     OR public.has_role(auth.uid(), 'coordinator'))
    AND (
      case_requests.user_id = auth.uid()
      OR (case_requests.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_requests.patient_id))
      OR (case_requests.clinic_id IS NOT NULL AND public.can_read_entity(auth.uid(), case_requests.clinic_id))
      OR (case_requests.doctor_id IS NOT NULL AND public.can_read_entity(auth.uid(), case_requests.doctor_id))
      OR (case_requests.lab_id  IS NOT NULL AND public.can_read_entity(auth.uid(), case_requests.lab_id))
      -- legacy text identity: 16 doctor_name + 14 lab_name rows still have no FK today
      OR (case_requests.doctor_id IS NULL AND COALESCE(case_requests.doctor_name,'') <> '' AND EXISTS (
            SELECT 1 FROM public.settings_entities se
            WHERE se.entity_type = 'doctor'
              AND lower(btrim(se.entity_name)) = lower(btrim(case_requests.doctor_name))
              AND public.can_read_entity(auth.uid(), se.id)))
      OR (case_requests.lab_id IS NULL AND COALESCE(case_requests.lab_name,'') <> '' AND EXISTS (
            SELECT 1 FROM public.settings_entities se
            WHERE se.entity_type = 'lab'
              AND lower(btrim(se.entity_name)) = lower(btrim(case_requests.lab_name))
              AND public.can_read_entity(auth.uid(), se.id)))
    )
  );

SELECT public.access_parity_take('post_crm_scoping');

DO $$
DECLARE gained int;
BEGIN
  SELECT count(*) INTO gained
  FROM public.access_parity_snapshots a
  JOIN public.access_parity_snapshots b
    ON b.label = 'post_crm_scoping'
   AND a.kind = b.kind
   AND a.user_id = b.user_id
   AND coalesce(a.patient_id::text,'') = coalesce(b.patient_id::text,'')
   AND coalesce(a.module,'') = coalesce(b.module,'')
   AND coalesce(a.action,'') = coalesce(b.action,'')
   AND coalesce(a.resource,'') = coalesce(b.resource,'')
  WHERE a.label = 'pre_crm_scoping'
    AND a.granted IS NOT TRUE
    AND b.granted IS TRUE;
  IF gained > 0 THEN
    RAISE EXCEPTION 'parity direction violation: % cells moved false->true', gained;
  END IF;
END $$;