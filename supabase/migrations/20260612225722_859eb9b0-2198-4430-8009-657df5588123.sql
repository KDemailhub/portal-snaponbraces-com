-- Seed event_reactions for billing lifecycle so finance/reception staff
-- get in-app notifications (and link them to /billing/...) — without this,
-- the Notifications "Billing" tab is empty for admin/accounts/reception
-- because only the patient owner was ever notified via sendNotification().
INSERT INTO public.event_reactions
  (event_type, name, handler, is_active, is_critical, run_order, condition, config, description)
VALUES
  ('invoice.created', 'notify_finance_invoice_created', 'notify_role', true, false, 100,
   '{}'::jsonb,
   '{"roles":["admin","accounts","receptionist"],"title":"Invoice created","body":"Invoice {{invoice_number}} created."}'::jsonb,
   'Notify accounts/reception when a new invoice is created.'),
  ('invoice.sent', 'notify_finance_invoice_sent', 'notify_role', true, false, 100,
   '{}'::jsonb,
   '{"roles":["admin","accounts","receptionist"],"title":"Invoice sent","body":"Invoice {{invoice_number}} sent."}'::jsonb,
   'Notify accounts/reception when an invoice is published / sent.'),
  ('receipt.recorded', 'notify_finance_receipt_recorded', 'notify_role', true, false, 100,
   '{}'::jsonb,
   '{"roles":["admin","accounts","receptionist"],"title":"Payment recorded","body":"Payment received on invoice {{invoice_number}}."}'::jsonb,
   'Notify accounts/reception when a payment is recorded.')
ON CONFLICT (event_type, name) DO UPDATE
  SET handler   = EXCLUDED.handler,
      is_active = EXCLUDED.is_active,
      config    = EXCLUDED.config,
      condition = EXCLUDED.condition;

-- Existing 'invoice.paid' reaction renders title/body via the dispatcher's
-- renderTitleBody() (link -> /billing). Make sure it's active.
UPDATE public.event_reactions
SET is_active = true,
    config = '{"roles":["admin","accounts","receptionist"]}'::jsonb
WHERE event_type = 'invoice.paid' AND name = 'notify_accounts';