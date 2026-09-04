insert into public.event_reactions (name, event_type, handler, run_order, is_active, is_critical, condition, config, description) values
('notify_case_submitted', 'case_request.submitted', 'notify_role', 10, true, false, '{}'::jsonb,
 '{"roles":["admin","coordinator"],"title":"New case request","body":"{{patient_name}} was submitted for review ({{request_type}}).","email_template":"case-submitted"}'::jsonb,
 'Notify admins and coordinators (in-app + email) when a case request is submitted.'),
('notify_clinical_finding_created', 'clinical_finding.created', 'notify_patient_doctor', 10, true, false, '{}'::jsonb,
 '{"title":"New clinical finding recorded","body":"A {{severity}} finding was recorded on this project."}'::jsonb,
 'Notify the project-linked doctor/team when a clinical finding is recorded.'),
('notify_invoice_updated', 'invoice.updated', 'notify_billing_stakeholders', 10, true, false, '{}'::jsonb,
 '{"title":"Invoice updated","body":"Invoice {{invoice_number}} is now {{new_status}}."}'::jsonb,
 'Notify billing stakeholders when an invoice changes status.'),
('notify_role_assigned', 'user.role_assigned', 'notify_user_from_payload', 10, true, false, '{"payload.op":"insert"}'::jsonb,
 '{"payload_key":"user_id","title":"New access granted","body":"You have been granted the {{role}} role.","email_template":"role-granted"}'::jsonb,
 'Notify a user (in-app + email) when a role is granted to them.')
on conflict (name) do update set config = excluded.config, is_active = true, handler = excluded.handler, condition = excluded.condition;