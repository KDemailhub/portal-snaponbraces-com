DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['appointments','assets','case_requests','ceph_analyses','ceph_vto_scenarios','circles','clinical_findings','clinical_notes','communications','expenses','inventory_items','invoices','journeys','patient_consents','patient_notes','phases','presets','procedure_records','production_jobs','purchase_requests','quick_captures','receipts','settings_entities','shipments','tools','treatment_plan_options','treatment_plans','visits','visual_guides'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS soft_delete_hide_from_non_admin ON public.%I', t);
    EXECUTE format('CREATE POLICY soft_delete_hide_from_non_admin ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (is_deleted IS NOT TRUE OR public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS soft_delete_hide_from_non_admin ON public.patients;
CREATE POLICY soft_delete_hide_from_non_admin ON public.patients AS RESTRICTIVE FOR SELECT TO authenticated
  USING (archived_at IS NULL OR public.has_role(auth.uid(), 'admin'));