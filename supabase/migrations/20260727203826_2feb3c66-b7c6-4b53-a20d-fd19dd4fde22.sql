INSERT INTO public.notification_templates (event_type, title_template, body_template, is_email_enabled, is_inapp_enabled, notify_related_parties, notify_admins, notify_actor, recipient_roles)
VALUES
  ('estimate.created',  'Estimate created — {{patient_name}}',  'Estimate {{invoice_number}} was created.', false, true,  true,  false, false, '{}'),
  ('estimate.sent',     'Estimate sent — {{patient_name}}',     'Estimate {{invoice_number}} was shared with the client.', true, true, true, false, false, '{}'),
  ('estimate.approved', 'Estimate approved — {{patient_name}}', 'Estimate {{invoice_number}} was approved by the client and converted to an invoice.', true, true, true, true, false, '{}'),
  ('estimate.rejected', 'Estimate declined — {{patient_name}}', 'Estimate {{invoice_number}} was declined by the client.', true, true, true, true, false, '{}'),
  ('invoice.sent',      'Invoice sent — {{patient_name}}',      'Invoice {{invoice_number}} was sent for {{amount}}.', true, true, true, false, false, '{}'),
  ('clinical_finding.created', 'New clinical finding — {{patient_name}}', 'A new clinical finding was recorded.', false, true, true, false, false, '{}'),
  ('user.role_assigned', 'Role updated', 'Your access role was updated.', true, true, false, true, false, '{}')
ON CONFLICT DO NOTHING;