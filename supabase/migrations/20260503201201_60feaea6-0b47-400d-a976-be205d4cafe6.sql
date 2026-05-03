
INSERT INTO public.notification_templates (event_type, title_template, body_template, is_email_enabled) VALUES
('aligner.change_overdue', 'Aligner change overdue', 'Aligner change for {{patient_name}} is overdue (step {{current_step}}).', true),
('appointment.checked_in', 'Patient checked in', '{{patient_name}} has checked in for the appointment.', false),
('appointment.completed', 'Appointment completed', 'Appointment for {{patient_name}} marked completed.', false),
('appointment.no_show', 'Appointment no-show', '{{patient_name}} did not show up for the appointment.', true),
('appointment.rescheduled', 'Appointment rescheduled', 'Appointment for {{patient_name}} was rescheduled to {{new_time}}.', true),
('case_request.converted', 'Case converted', 'Case request {{case_title}} has been converted into a project.', true),
('case_request.submitted', 'New case request', 'A new case request {{case_title}} has been submitted.', true),
('clinical_finding.created', 'New clinical finding', 'A new clinical finding was logged for {{patient_name}}.', false),
('inventory.low_stock', 'Low stock alert', '{{item_name}} is below threshold ({{quantity}} left).', true),
('invoice.paid', 'Invoice paid', 'Invoice {{invoice_number}} for {{patient_name}} has been paid.', true),
('job.stage_changed', 'Production stage updated', 'Job for {{patient_name}} moved to stage {{new_stage}}.', false),
('production_job.created', 'Production job created', 'A new production job was created for {{patient_name}}.', false),
('shipment.created', 'Shipment created', 'A shipment was created for {{patient_name}}.', true),
('shipment.delivered', 'Shipment delivered', 'Shipment for {{patient_name}} has been delivered.', true),
('treatment_plan.approved', 'Treatment plan approved', 'Treatment plan for {{patient_name}} has been approved.', true),
('treatment_plan.completed', 'Treatment plan completed', 'Treatment plan for {{patient_name}} has been completed.', true)
ON CONFLICT (event_type) DO NOTHING;
