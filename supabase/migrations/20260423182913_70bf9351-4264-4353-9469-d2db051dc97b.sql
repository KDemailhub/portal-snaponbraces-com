-- Seed Phase 3 event reactions to consume triggers added in 20260423181413.
-- Idempotent via unique (event_type, name) — re-running is safe.

-- Ensure uniqueness for ON CONFLICT target
CREATE UNIQUE INDEX IF NOT EXISTS event_reactions_event_type_name_key
  ON public.event_reactions (event_type, name);

INSERT INTO public.event_reactions
  (event_type, name, handler, is_active, is_critical, run_order, condition, config, description)
VALUES
  ('job.stage_changed', 'notify_dispatch', 'notify_role', true, false, 100,
   '{"new_stage": "ready_dispatch"}'::jsonb,
   '{"roles": ["dispatch", "coordinator"], "title": "Job ready for dispatch", "body": "A production job has reached ready_dispatch."}'::jsonb,
   'Notify dispatch + coordinator when a job reaches ready_dispatch.'),
  ('job.stage_changed', 'notify_patient_doctor_dispatched', 'notify_patient_doctor', true, false, 100,
   '{"new_stage": "dispatched"}'::jsonb,
   '{"title": "Your case has shipped", "body": "Production job has been dispatched."}'::jsonb,
   'Notify linked patient + doctor when a job is dispatched.'),
  ('job.stage_changed', 'mark_plan_complete', 'mark_plan_complete', true, false, 110,
   '{"new_stage": "delivered"}'::jsonb,
   '{}'::jsonb,
   'Mark the parent treatment plan complete when all its jobs are delivered.'),
  ('job.stage_changed', 'notify_qc', 'notify_role', true, false, 100,
   '{"new_stage": "qc"}'::jsonb,
   '{"roles": ["coordinator", "production"], "title": "Job entered QC", "body": "A production job is in QC review."}'::jsonb,
   'Alert QC reviewers when a job enters QC.'),
  ('invoice.paid', 'notify_accounts', 'notify_role', true, false, 100,
   '{}'::jsonb,
   '{"roles": ["accounts", "admin"], "title": "Invoice paid", "body": "An invoice has been marked as paid."}'::jsonb,
   'Notify accounts + admin when an invoice is paid.'),
  ('appointment.confirmed', 'notify_patient_doctor_appt', 'notify_patient_doctor', true, false, 100,
   '{}'::jsonb,
   '{"title": "Appointment confirmed", "body": "An appointment has been confirmed."}'::jsonb,
   'Notify patient + doctor when an appointment is confirmed.'),
  ('inventory.low_stock', 'notify_inventory', 'notify_role', true, false, 100,
   '{}'::jsonb,
   '{"roles": ["production", "accounts", "admin"], "title": "Low stock alert", "body": "An inventory item dropped below its minimum threshold."}'::jsonb,
   'Alert production, accounts, and admins when stock is low.')
ON CONFLICT (event_type, name) DO NOTHING;