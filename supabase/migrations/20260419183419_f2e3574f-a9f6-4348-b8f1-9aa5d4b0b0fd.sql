
CREATE INDEX IF NOT EXISTS idx_clinical_findings_patient_active ON public.clinical_findings(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_clinical_notes_patient_active ON public.clinical_notes(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_procedure_records_patient ON public.procedure_records(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_invoices_patient_active ON public.invoices(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_invoices_user ON public.invoices(user_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_phases_patient_active ON public.phases(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_treatment_plans_phase_active ON public.treatment_plans(phase_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_plan_sections_plan ON public.plan_sections(plan_id);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_date ON public.appointments(patient_id, appointment_date) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_production_jobs_patient ON public.production_jobs(patient_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_tasks_patient ON public.tasks(patient_id);
CREATE INDEX IF NOT EXISTS idx_patients_active ON public.patients(created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_case_requests_user_active ON public.case_requests(user_id, created_at DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_assets_related ON public.assets(related_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_communications_case ON public.communications(case_id, created_at DESC) WHERE is_deleted = false;
