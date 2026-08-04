INSERT INTO public.notification_templates (event_type, title_template, body_template, is_inapp_enabled, is_email_enabled, notify_related_parties, notify_admins, notify_actor, recipient_roles)
VALUES ('production.stage_changed', 'Production update — {{patient_name}}', 'Moved from {{from_status}} to {{to_status}}', true, false, true, false, false, '{}')
ON CONFLICT (event_type) DO NOTHING;