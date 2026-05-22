-- Wave 4: Security hardening — lock down SECURITY DEFINER EXECUTE privileges.

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef = true
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END $$;

DO $$
DECLARE
  fn text;
  authed_rpcs text[] := ARRAY[
    'revoke_booking_token','upsert_booking_token','issue_capture_token','set_patient_portal_pin',
    'get_my_inbox','dashboard_counts','hub_search','emit_event','log_state_change',
    'resolve_event','retry_event','analytics_summary','get_available_slots',
    'acknowledge_lot_receipt','approve_lot_production','handover_lot','plan_aligner_lots',
    'adjust_aligner_due_date','adjust_aligner_schedule','reschedule_aligner_series','supersede_aligner_treatment',
    'approve_device_lot_production','request_production_from_report','cancel_vendor_order',
    'link_vendor_order_to_invoice','supersede_device_lot','mark_vendor_received',
    'bulk_update_device_lot_status','has_permission','has_role','can_access_patient',
    'can_access_plan','can_access_plan_by_id','can_access_job','can_access_entity',
    'can_access_storage_path','realtime_can_read_topic','check_intent_rate_limit',
    'check_quick_capture_rate','find_next_slot','patient_portal_summary','ensure_auto_task'
  ];
  r record;
BEGIN
  FOREACH fn IN ARRAY authed_rpcs LOOP
    FOR r IN
      SELECT p.oid::regprocedure::text AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = fn
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    END LOOP;
  END LOOP;
END $$;

DO $$
DECLARE
  fn text;
  anon_rpcs text[] := ARRAY[
    'create_public_booking','get_public_booking_slots',
    'get_patient_portal','submit_patient_portal_action',
    'resolve_capture_token','verify_signed_consent'
  ];
  r record;
BEGIN
  FOREACH fn IN ARRAY anon_rpcs LOOP
    FOR r IN
      SELECT p.oid::regprocedure::text AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = fn
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.sig);
    END LOOP;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "ppp_public_direct_read" ON storage.objects;
CREATE POLICY "ppp_authed_or_admin_read"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'patient-portal-photos'
    AND (
      auth.role() = 'service_role'
      OR has_role(auth.uid(), 'admin')
      OR can_access_storage_path(auth.uid(), name)
    )
  );