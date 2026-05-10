-- Revoke EXECUTE from authenticated for purely internal trigger/cron helpers.
DO $$
DECLARE
  r record;
  internal_funcs text[] := ARRAY[
    -- trigger functions
    'tg_aligner_change_lot_advance','tg_aligner_team_audit','tg_auto_plan_lots_on_treatment',
    'tg_consent_to_note','tg_device_lot_state_to_note','tg_finding_auto_task','tg_finding_to_note',
    'tg_invoice_mark_procedures_billed','tg_invoice_to_note','tg_job_auto_task','tg_lot_state_to_note',
    'tg_patient_auto_task',
    'auto_archive_audit_logs','auto_consume_inventory_on_job_completion',
    'auto_create_invoice_on_job_completion','auto_grant_root_admin',
    'handle_first_admin','handle_new_user',
    'link_auth_user_to_patients','link_patient_to_auth_user','link_role_to_patients',
    'enforce_signup_gate',
    -- emit_* trigger fns and cron-invoked emits
    'emit_appointment_confirmed','emit_appointment_rescheduled','emit_appointment_status_change',
    'emit_capacity_overload','emit_case_request_converted','emit_case_request_submitted',
    'emit_clinical_finding_created','emit_consent_signed','emit_inventory_low_stock',
    'emit_invoice_paid','emit_job_stage_changed','emit_overdue_invoices',
    'emit_shipment_lifecycle','emit_treatment_plan_status_change',
    -- email queue helpers (service_role only via edge functions)
    'enqueue_email','read_email_batch','delete_email','move_to_dlq',
    -- internal event dispatch
    'claim_pending_events'
  ];
BEGIN
  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef = true
      AND n.nspname = 'public'
      AND p.proname = ANY(internal_funcs)
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', r.proname, r.args);
  END LOOP;
END $$;