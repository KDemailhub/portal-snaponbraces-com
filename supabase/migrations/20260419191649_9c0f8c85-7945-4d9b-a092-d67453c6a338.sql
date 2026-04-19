-- Auth/role hot paths
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_assignments_user_id ON public.user_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_user_assignments_user_expires ON public.user_assignments(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_user_assignments_type_value ON public.user_assignments(assignment_type, assignment_value);

-- Clinical hot paths
CREATE INDEX IF NOT EXISTS idx_clinical_findings_patient ON public.clinical_findings(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_clinical_findings_provider ON public.clinical_findings(provider_id);
CREATE INDEX IF NOT EXISTS idx_clinical_notes_patient ON public.clinical_notes(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_treatment_plan_options_patient ON public.treatment_plan_options(patient_id, is_deleted, status);
CREATE INDEX IF NOT EXISTS idx_procedure_records_patient ON public.procedure_records(patient_id, is_deleted, status);
CREATE INDEX IF NOT EXISTS idx_patient_consents_patient ON public.patient_consents(patient_id, is_deleted, status);
CREATE INDEX IF NOT EXISTS idx_tasks_patient ON public.tasks(patient_id, status);

-- Project/relational hot paths
CREATE INDEX IF NOT EXISTS idx_assets_case ON public.assets(case_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_case_requests_patient ON public.case_requests(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_phases_patient ON public.phases(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_treatment_plans_phase ON public.treatment_plans(phase_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON public.appointments(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_invoices_patient ON public.invoices(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_production_jobs_patient ON public.production_jobs(patient_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read);