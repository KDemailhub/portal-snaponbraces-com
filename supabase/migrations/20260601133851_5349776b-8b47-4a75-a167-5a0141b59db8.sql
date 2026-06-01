
-- Single-column patient_id indexes
CREATE INDEX IF NOT EXISTS idx_phases_patient_id ON public.phases (patient_id);
CREATE INDEX IF NOT EXISTS idx_clinical_findings_patient_id ON public.clinical_findings (patient_id);
CREATE INDEX IF NOT EXISTS idx_clinical_notes_patient_id ON public.clinical_notes (patient_id);
CREATE INDEX IF NOT EXISTS idx_procedure_records_patient_id ON public.procedure_records (patient_id);
CREATE INDEX IF NOT EXISTS idx_invoices_patient_id ON public.invoices (patient_id);
CREATE INDEX IF NOT EXISTS idx_production_jobs_patient_id ON public.production_jobs (patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_id ON public.appointments (patient_id);
CREATE INDEX IF NOT EXISTS idx_tasks_patient_id ON public.tasks (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_notes_patient_id ON public.patient_notes (patient_id);
CREATE INDEX IF NOT EXISTS idx_shipments_patient_id ON public.shipments (patient_id);

-- Composite (patient_id, created_at desc) for timeline pages
CREATE INDEX IF NOT EXISTS idx_clinical_findings_patient_created
  ON public.clinical_findings (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clinical_notes_patient_created
  ON public.clinical_notes (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_procedure_records_patient_created
  ON public.procedure_records (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patient_notes_patient_created
  ON public.patient_notes (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_patient_created
  ON public.invoices (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_production_jobs_patient_created
  ON public.production_jobs (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_date
  ON public.appointments (patient_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_patient_created
  ON public.tasks (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipments_patient_created
  ON public.shipments (patient_id, created_at DESC);

-- Auditing / role checks — hot RLS predicates
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_role ON public.user_roles (user_id, role);

-- AI usage dashboard scans
CREATE INDEX IF NOT EXISTS idx_ai_usage_function ON public.ai_usage (function_name, day DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_model ON public.ai_usage (model, day DESC);
