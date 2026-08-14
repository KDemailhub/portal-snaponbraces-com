-- 1. Alias registry: old/duplicate keys → canonical key ------------------------
CREATE TABLE IF NOT EXISTS public.notification_event_aliases (
  alias text PRIMARY KEY,
  canonical text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.notification_event_aliases TO authenticated;
GRANT ALL ON public.notification_event_aliases TO service_role;

ALTER TABLE public.notification_event_aliases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "aliases readable by authenticated" ON public.notification_event_aliases;
CREATE POLICY "aliases readable by authenticated"
  ON public.notification_event_aliases FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "aliases managed by admins" ON public.notification_event_aliases;
CREATE POLICY "aliases managed by admins"
  ON public.notification_event_aliases FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.notification_event_aliases (alias, canonical, reason) VALUES
  ('appointment_cancelled',   'appointment.cancelled',   'underscore duplicate of the trigger-emitted key'),
  ('appointment_rescheduled', 'appointment.rescheduled', 'underscore duplicate of the trigger-emitted key'),
  ('plan_published',          'plan.published',          'underscore duplicate; plan.published is emitted'),
  ('finding_created',         'clinical_finding.created','underscore duplicate of the trigger-emitted key'),
  ('low_stock_alert',         'inventory.low_stock',     'underscore duplicate of the trigger-emitted key'),
  ('payment_received',        'receipt.recorded',        'underscore duplicate of the trigger-emitted key'),
  ('invoice_sent',            'invoice.sent',            'underscore duplicate of the trigger-emitted key'),
  ('production.stage_changed','job.stage_changed',       'two names for the same production stage event')
ON CONFLICT (alias) DO UPDATE SET canonical = EXCLUDED.canonical, reason = EXCLUDED.reason;

CREATE OR REPLACE FUNCTION public.notification_canonical_event(_event_type text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT a.canonical FROM public.notification_event_aliases a WHERE a.alias = _event_type), _event_type);
$$;

GRANT EXECUTE ON FUNCTION public.notification_canonical_event(text) TO authenticated, service_role;

-- 2. Disable the two genuinely dead duplicate templates ------------------------
UPDATE public.notification_templates
   SET is_email_enabled = false, is_inapp_enabled = false
 WHERE event_type IN ('appointment_cancelled', 'plan_published');

-- 3. Add in-app templates for events that are emitted but had no message ------
--    Email intentionally disabled: email delivery is out of scope here.
INSERT INTO public.notification_templates
  (event_type, title_template, body_template, is_email_enabled, is_inapp_enabled)
VALUES
  ('appointment.confirmed',           'Appointment confirmed: {{patient_name}}', 'The appointment for {{patient_name}} on {{appointment_date}} at {{start_time}} is confirmed.', false, true),
  ('invoice.overdue',                 'Invoice overdue: {{invoice_number}}',     'Invoice {{invoice_number}} for {{patient_name}} is past its due date ({{due_date}}). Balance due {{balance_due}}.', false, true),
  ('invoice.credited',                'Credit note issued: {{invoice_number}}',  'A credit note {{credit_note_number}} was issued against invoice {{invoice_number}}. New balance {{new_balance_due}}.', false, true),
  ('invoice.cancelled',               'Invoice cancelled: {{invoice_number}}',   'Invoice {{invoice_number}} for {{patient_name}} was cancelled.', false, true),
  ('consent.signed',                  'Consent signed: {{patient_name}}',        'A consent form was signed for {{patient_name}}.', false, true),
  ('inventory.low_stock',             'Low stock: {{item_name}}',                '{{item_name}} is down to {{current_stock}} (minimum {{min_stock}}).', false, true),
  ('shipment.created',                'Shipment created for {{patient_name}}',   'A shipment was created{{tracking_number}} for {{patient_name}}.', false, true),
  ('production.capacity_overload',    'Production capacity overloaded',          '{{active_jobs}} jobs are active and {{awaiting_approval}} are awaiting approval.', false, true),
  ('booking.approved',                'Booking approved: {{patient_name}}',      'The booking request for {{patient_name}} was approved for {{appointment_date}}.', false, true),
  ('booking_link.minted',             'Booking link issued',                     'A booking link was issued for {{patient_name}}. It expires {{expires_at}}.', false, true),
  ('booking_link.revoked',            'Booking link revoked',                    'A booking link for {{patient_name}} was revoked.', false, true),
  ('case_published',                  'Plan published: {{patient_name}}',        'The plan {{case_type}} for {{patient_name}} has been published and shared.', false, true),
  ('aligner_lot.production_due',      'Aligner lot due for production',          'Lot {{lot_number}} for {{patient_name}} is due to start production.', false, true),
  ('aligner_lot.production_started',  'Aligner lot in production',               'Lot {{lot_number}} for {{patient_name}} has started production.', false, true),
  ('aligner_lot.acknowledged',        'Aligner lot receipt acknowledged',        'Receipt of lot {{lot_number}} for {{patient_name}} was acknowledged.', false, true),
  ('aligner_lot.handed_over',         'Aligner lot handed over',                 'Lot {{lot_number}} for {{patient_name}} was handed over.', false, true),
  ('device_lot.created',              'Device lot created',                      'Lot {{lot_number}} for {{patient_name}} was created.', false, true),
  ('device_lot.approval_requested',   'Device lot needs approval',               'Lot {{lot_number}} for {{patient_name}} is awaiting production approval.', false, true),
  ('device_lot.approved',             'Device lot approved',                     'Lot {{lot_number}} for {{patient_name}} was approved for production.', false, true),
  ('device_lot.handed_over',          'Device lot handed over',                  'Lot {{lot_number}} for {{patient_name}} was handed over.', false, true)
ON CONFLICT DO NOTHING;

-- 4. Repoint / deduplicate reaction rules -------------------------------------
UPDATE public.event_reactions
   SET event_type = 'appointment.rescheduled',
       description = 'Notify the assigned doctor/team when an appointment is rescheduled. Repointed from the underscore key, which the trigger never emits.'
 WHERE name = 'notify_appointment_rescheduled';

UPDATE public.event_reactions
   SET is_active = false,
       description = 'Disabled: duplicate of notify_plan_published (plan.published). Kept for history.'
 WHERE name = 'notify_plan_finalized';

-- 5. Live reconciliation report ------------------------------------------------
CREATE OR REPLACE FUNCTION public.notification_key_reconciliation()
RETURNS TABLE (
  event_type text,
  canonical text,
  has_template boolean,
  template_enabled boolean,
  rule_count integer,
  active_rule_count integer,
  emitted_count bigint,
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
    UNION SELECT a.alias FROM public.notification_event_aliases a
  ), agg AS (
    SELECT
      k.event_type,
      public.notification_canonical_event(k.event_type) AS canonical,
      EXISTS (SELECT 1 FROM public.notification_templates t WHERE t.event_type = k.event_type) AS has_template,
      EXISTS (SELECT 1 FROM public.notification_templates t
               WHERE t.event_type = k.event_type AND (t.is_inapp_enabled OR t.is_email_enabled)) AS template_enabled,
      (SELECT count(*)::int FROM public.event_reactions r WHERE r.event_type = k.event_type) AS rule_count,
      (SELECT count(*)::int FROM public.event_reactions r WHERE r.event_type = k.event_type AND r.is_active) AS active_rule_count,
      (SELECT count(*) FROM public.domain_events d WHERE d.event_type = k.event_type) AS emitted_count
    FROM keys k
  )
  SELECT a.event_type, a.canonical, a.has_template, a.template_enabled,
         a.rule_count, a.active_rule_count, a.emitted_count,
         CASE
           WHEN a.canonical <> a.event_type THEN 'alias → ' || a.canonical
           WHEN a.emitted_count > 0 AND NOT a.has_template THEN 'emitted, no template'
           WHEN a.emitted_count > 0 AND NOT a.template_enabled THEN 'emitted, template disabled'
           WHEN a.emitted_count = 0 AND a.rule_count > 0 THEN 'rule waiting for an emitter'
           WHEN a.emitted_count = 0 AND a.has_template THEN 'template waiting for an emitter'
           ELSE 'ok'
         END AS verdict
  FROM agg a
  ORDER BY a.event_type;
$$;

GRANT EXECUTE ON FUNCTION public.notification_key_reconciliation() TO authenticated, service_role;