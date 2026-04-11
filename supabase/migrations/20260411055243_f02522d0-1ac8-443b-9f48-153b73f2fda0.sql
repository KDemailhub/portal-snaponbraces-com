
-- Add check-in columns to appointments
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS checked_in_by uuid;

-- Patient role RLS policies using user_assignments with type='patient'

CREATE POLICY "Patient read own appointments"
ON public.appointments FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = appointments.patient_id
  )
);

CREATE POLICY "Patient read own treatment_plan_options"
ON public.treatment_plan_options FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = treatment_plan_options.patient_id
  )
);

CREATE POLICY "Patient read own consents"
ON public.patient_consents FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = patient_consents.patient_id
  )
);

CREATE POLICY "Patient read own procedures"
ON public.procedure_records FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = procedure_records.patient_id
  )
);

CREATE POLICY "Patient read own findings"
ON public.clinical_findings FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = clinical_findings.patient_id
  )
);

CREATE POLICY "Patient read own patient record"
ON public.patients FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'patient') AND
  EXISTS (
    SELECT 1 FROM user_assignments ua
    WHERE ua.assignment_type = 'patient' AND ua.assignment_value = patients.id::text AND ua.user_id = auth.uid()
  )
);
