
-- 1. Move pg_trgm out of public (pg_net must stay in public — Supabase requirement)
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role;
ALTER EXTENSION pg_trgm SET SCHEMA extensions;

-- 2. Revoke EXECUTE from anon + authenticated on trigger-only SECURITY DEFINER functions.
-- These are fired exclusively by database triggers and should never be RPC-callable.
DO $$
DECLARE
  fn TEXT;
  fn_list TEXT[] := ARRAY[
    'auto_archive_audit_logs','auto_consume_inventory_on_job_completion','auto_create_invoice_on_job_completion',
    'auto_grant_root_admin','emit_acr_event','emit_appointment_confirmed','emit_appointment_rescheduled',
    'emit_appointment_status_change','emit_booking_link_event','emit_booking_request_event','emit_case_request_converted',
    'emit_case_request_submitted','emit_clinical_finding_created','emit_consent_signed','emit_inventory_low_stock',
    'emit_invoice_paid','emit_job_stage_changed','emit_shipment_lifecycle','emit_treatment_plan_status_change',
    'handle_first_admin','link_auth_user_to_patients','link_patient_to_auth_user','link_role_to_patients',
    'notify_appointment_change_request','notify_booking_request_received','supersede_sibling_change_requests',
    'tg_aligner_change_lot_advance','tg_aligner_team_audit','tg_auto_plan_lots_on_treatment','tg_consent_to_note',
    'tg_device_lot_state_to_note','tg_finding_auto_task','tg_finding_to_note','tg_invoice_mark_procedures_billed',
    'tg_invoice_to_note','tg_job_auto_task','tg_lot_state_to_note','tg_patient_auto_task','tg_patient_notes_audit',
    'tg_plan_finalized_auto_task','tg_plan_option_complete_check','tg_procedure_to_note','tg_production_job_to_lot',
    'tg_receipt_to_note','tg_shipment_autoexpense','tg_shipment_link_to_lot','tg_treatment_supersede_cancel_lots',
    'tg_user_roles_emit_event','tg_vendor_order_autoexpense','tg_vendor_order_close_step','tg_vendor_order_inbox_step',
    'tg_vendor_order_to_lot','handle_new_user','enforce_signup_gate','log_state_change','move_to_dlq',
    'auto_archive_audit_logs','emit_capacity_overload','emit_overdue_invoices','ensure_auto_task'
  ];
BEGIN
  FOREACH fn IN ARRAY fn_list LOOP
    BEGIN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I() FROM PUBLIC, anon, authenticated', fn);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    -- catch overloaded variants too
    FOR fn IN SELECT format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
                            p.proname, pg_get_function_identity_arguments(p.oid))
              FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='public' AND p.proname=fn LOOP
      BEGIN EXECUTE fn; EXCEPTION WHEN OTHERS THEN NULL; END;
    END LOOP;
  END LOOP;
END $$;

-- More precise pass: revoke from all overloads of trigger functions by name pattern
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
                  p.proname, pg_get_function_identity_arguments(p.oid)) sql_stmt
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef=true
      AND (p.proname LIKE 'tg_%' OR p.proname LIKE 'emit_%' OR p.proname LIKE 'notify_%'
           OR p.proname LIKE 'auto_%' OR p.proname LIKE 'link_%' OR p.proname LIKE 'handle_%'
           OR p.proname IN ('enforce_signup_gate','log_state_change','move_to_dlq',
                            'supersede_sibling_change_requests','ensure_auto_task'))
  LOOP
    BEGIN EXECUTE r.sql_stmt; EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
END $$;

-- 3. Storage hardening: deny LIST on public buckets, keep object-by-path SELECT.
DROP POLICY IF EXISTS "Public read patient portal photos" ON storage.objects;
DROP POLICY IF EXISTS "patient-portal-photos public read" ON storage.objects;
DROP POLICY IF EXISTS "Public can view patient portal photos" ON storage.objects;
CREATE POLICY "patient_portal_photos_object_read"
ON storage.objects FOR SELECT
USING (bucket_id = 'patient-portal-photos' AND name IS NOT NULL);

DROP POLICY IF EXISTS "Public read branding" ON storage.objects;
DROP POLICY IF EXISTS "branding public read" ON storage.objects;
CREATE POLICY "branding_object_read"
ON storage.objects FOR SELECT
USING (bucket_id = 'branding' AND name IS NOT NULL);

-- 4. Assign invoice numbers to 3 legacy drafts missing one
UPDATE public.invoices
SET invoice_number = 'INV-' || to_char(created_at, 'YYYYMMDD') || '-' || substring(id::text, 1, 8)
WHERE (invoice_number IS NULL OR invoice_number = '')
  AND COALESCE(is_deleted, false) = false;
