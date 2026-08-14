-- Item 7 (corrective): close the three EMITTED-BUT-UNHANDLED events where a real
-- person should be told something, and make the reconciliation report state the
-- honest verdict for every key instead of a vague "may be app-triggered".
--
-- Split rationale (audited against code call sites, not guessed):
--   booking.approved     -> emitted by booking-request-decide, NO rule, NO direct
--                           notify. The patient was never told their booking was
--                           approved. REAL MISSING NOTIFICATION -> rule added.
--   invoice.cancelled    -> emitted by services/billing, no rule, no direct
--                           notify. Billing/accounts never learned. -> rule added.
--   invoice.credited     -> emitted by the credit-note path, no rule, no direct
--                           notify. A credit note (client money) was silent. -> rule added.
--   case_request.submitted, clinical_finding.created -> emitted AND the app calls
--                           sendNotification directly (CaseSubmission.tsx:818,
--                           ClinicalFindingsPanel). Adding a rule would DOUBLE
--                           notify. Left rule-less on purpose.
--   invoice.updated, user.role_assigned -> audit/ledger events, no recipient.

INSERT INTO public.event_reactions (event_type, name, handler, is_active, is_critical, run_order, description, config)
VALUES
  ('booking.approved', 'notify_booking_approved', 'notify_patient_doctor', true, false, 10,
   'Patient + care team are told an appointment request was approved.',
   '{"title":"Booking approved","body":"An appointment request for {{patient_name}} was approved."}'::jsonb),
  ('invoice.cancelled', 'notify_billing_invoice_cancelled', 'notify_billing_stakeholders', true, false, 90,
   'Billing stakeholders are told an invoice was cancelled.',
   '{"title":"Invoice cancelled","body":"Invoice {{invoice_number}} was cancelled.","global_roles":["admin","accounts","coordinator","sales"]}'::jsonb),
  ('invoice.credited', 'notify_billing_invoice_credited', 'notify_billing_stakeholders', true, false, 90,
   'Billing stakeholders are told a credit note was issued against an invoice.',
   '{"title":"Credit note issued","body":"A credit note was issued against invoice {{invoice_number}}.","global_roles":["admin","accounts","coordinator","sales"]}'::jsonb)
ON CONFLICT DO NOTHING;

DROP FUNCTION IF EXISTS public.notification_key_reconciliation();

CREATE FUNCTION public.notification_key_reconciliation()
RETURNS TABLE (
  event_type text,
  canonical text,
  has_template boolean,
  template_enabled boolean,
  emitted_count bigint,
  rule_count bigint,
  active_rule_count bigint,
  verdict text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH keys AS (
    SELECT t.event_type FROM public.notification_templates t
    UNION SELECT r.event_type FROM public.event_reactions r
    UNION SELECT d.event_type FROM public.domain_events d
  ),
  -- Events whose notification is sent directly by application code; a reaction
  -- rule here would deliver the same message twice.
  app_triggered(k) AS (
    VALUES ('case_request.submitted'),('clinical_finding.created'),('finding_created'),
           ('estimate.created'),('estimate.sent'),('new_remark'),('plan.published'),
           ('case_accepted'),('case_rejected'),('case_on_hold'),('case_completed'),
           ('case_published'),('case_converted'),('consent_signed'),('consent.signed'),
           ('appointment_created'),('appointment_requested'),('appointment_rescheduled'),
           ('aligner_team_update'),('invoice_sent'),('payment_received'),('mention'),
           ('critical_event'),('expense.recorded'),('invoice.deleted'),('low_stock_alert'),
           ('plan_finalized'),('plan_published'),('plan_unfinalized'),('procedure_started'),
           ('procedure_completed'),('progress_photo_uploaded'),('stage_backward'),
           ('production.stage_changed'),('treatment_plan.approved'),('treatment_plan.completed')
  ),
  -- Ledger/audit events with no human recipient by design.
  audit_only(k) AS (
    VALUES ('invoice.updated'),('user.role_assigned'),('booking_link.minted'),
           ('booking_link.revoked'),('job.stage_changed')
  )
  SELECT
    k.event_type,
    public.notification_canonical_event(k.event_type) AS canonical,
    EXISTS (SELECT 1 FROM public.notification_templates t WHERE t.event_type = k.event_type) AS has_template,
    COALESCE((SELECT bool_or(COALESCE(t.is_inapp_enabled, true) OR COALESCE(t.is_email_enabled, false))
              FROM public.notification_templates t WHERE t.event_type = k.event_type), false) AS template_enabled,
    (SELECT count(*) FROM public.domain_events d WHERE d.event_type = k.event_type) AS emitted_count,
    (SELECT count(*) FROM public.event_reactions r WHERE r.event_type = k.event_type) AS rule_count,
    (SELECT count(*) FROM public.event_reactions r WHERE r.event_type = k.event_type AND r.is_active) AS active_rule_count,
    CASE
      WHEN public.notification_canonical_event(k.event_type) <> k.event_type
        THEN 'alias -> ' || public.notification_canonical_event(k.event_type)
      WHEN (SELECT count(*) FROM public.event_reactions r WHERE r.event_type = k.event_type AND r.is_active) > 0
        THEN 'ok (server rule)'
      WHEN k.event_type IN (SELECT k FROM app_triggered)
        THEN 'ok (app-triggered — rule would double-send)'
      WHEN k.event_type IN (SELECT k FROM audit_only)
        THEN 'audit-only (no recipient by design)'
      WHEN (SELECT count(*) FROM public.domain_events d WHERE d.event_type = k.event_type) > 0
        THEN 'GAP — emitted with no handler and no app notify'
      ELSE 'dormant (never emitted, no handler)'
    END AS verdict
  FROM keys k
  ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION public.notification_key_reconciliation() FROM anon;
GRANT EXECUTE ON FUNCTION public.notification_key_reconciliation() TO authenticated;