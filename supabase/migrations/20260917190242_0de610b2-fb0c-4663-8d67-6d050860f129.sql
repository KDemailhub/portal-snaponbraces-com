-- Write-path hardening: writing to a project's records requires access to that project.

-- ============ tasks ============
DROP POLICY IF EXISTS "Users can insert tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can update accessible tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can delete own tasks" ON public.tasks;

CREATE POLICY "Insert tasks on accessible projects"
ON public.tasks FOR INSERT TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'admin')
  OR (
    created_by = auth.uid()
    AND public.can_access_patient(auth.uid(), patient_id)
    AND (assigned_to IS NULL OR public.can_access_patient(assigned_to, patient_id))
  )
);

CREATE POLICY "Update tasks on accessible projects"
ON public.tasks FOR UPDATE TO authenticated
USING (
  has_role(auth.uid(), 'admin')
  OR ((created_by = auth.uid() OR assigned_to = auth.uid() OR public.can_access_patient(auth.uid(), patient_id))
      AND public.can_access_patient(auth.uid(), patient_id))
)
WITH CHECK (
  has_role(auth.uid(), 'admin')
  OR (
    public.can_access_patient(auth.uid(), patient_id)
    AND (assigned_to IS NULL OR public.can_access_patient(assigned_to, patient_id))
  )
);

CREATE POLICY "Delete tasks on accessible projects"
ON public.tasks FOR DELETE TO authenticated
USING (
  has_role(auth.uid(), 'admin')
  OR (created_by = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
);

-- ============ clinical_notes ============
DROP POLICY IF EXISTS "Provider manage clinical_notes" ON public.clinical_notes;
DROP POLICY IF EXISTS "Admin or provider can delete clinical_notes" ON public.clinical_notes;

CREATE POLICY "Provider insert clinical_notes on accessible projects"
ON public.clinical_notes FOR INSERT TO authenticated
WITH CHECK (
  provider_id = auth.uid()
  AND public.can_access_patient(auth.uid(), patient_id)
);

CREATE POLICY "Provider update clinical_notes on accessible projects"
ON public.clinical_notes FOR UPDATE TO authenticated
USING (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
WITH CHECK (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Provider read own clinical_notes"
ON public.clinical_notes FOR SELECT TO authenticated
USING (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Delete clinical_notes on accessible projects"
ON public.clinical_notes FOR DELETE TO authenticated
USING (
  has_role(auth.uid(), 'admin')
  OR (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
);

-- ============ clinical_findings ============
DROP POLICY IF EXISTS "Provider manage own findings" ON public.clinical_findings;

CREATE POLICY "Provider insert findings on accessible projects"
ON public.clinical_findings FOR INSERT TO authenticated
WITH CHECK (
  provider_id = auth.uid()
  AND public.can_access_patient(auth.uid(), patient_id)
  AND (created_by IS NULL OR created_by = auth.uid())
);

CREATE POLICY "Provider update findings on accessible projects"
ON public.clinical_findings FOR UPDATE TO authenticated
USING (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
WITH CHECK (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Delete findings on accessible projects"
ON public.clinical_findings FOR DELETE TO authenticated
USING (
  has_role(auth.uid(), 'admin')
  OR (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
);

-- ============ procedure_records ============
DROP POLICY IF EXISTS "Provider manage procedures" ON public.procedure_records;
DROP POLICY IF EXISTS "Admin or provider can delete procedures" ON public.procedure_records;

CREATE POLICY "Provider insert procedures on accessible projects"
ON public.procedure_records FOR INSERT TO authenticated
WITH CHECK (
  provider_id = auth.uid()
  AND public.can_access_patient(auth.uid(), patient_id)
);

CREATE POLICY "Provider update procedures on accessible projects"
ON public.procedure_records FOR UPDATE TO authenticated
USING (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
WITH CHECK (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Delete procedures on accessible projects"
ON public.procedure_records FOR DELETE TO authenticated
USING (
  has_role(auth.uid(), 'admin')
  OR (provider_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
);

-- ============ production_jobs ============
-- Named designer/technician is an EXPLICIT, documented exception: the bench works
-- from a job ticket, not a chart. Everything else needs project access.
DROP POLICY IF EXISTS "Production staff can insert jobs" ON public.production_jobs;
DROP POLICY IF EXISTS "Production staff can update jobs" ON public.production_jobs;

CREATE POLICY "Insert jobs on accessible projects"
ON public.production_jobs FOR INSERT TO authenticated
WITH CHECK (
  (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'customer_agent'))
  AND (patient_id IS NULL OR public.can_access_patient(auth.uid(), patient_id))
);

CREATE POLICY "Update jobs on accessible projects or as named holder"
ON public.production_jobs FOR UPDATE TO authenticated
USING (
  (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'designer')
   OR assigned_designer = auth.uid() OR assigned_technician = auth.uid())
  AND (
    patient_id IS NULL
    OR public.can_access_patient(auth.uid(), patient_id)
    OR assigned_designer = auth.uid()
    OR assigned_technician = auth.uid()
  )
)
WITH CHECK (
  patient_id IS NULL
  OR public.can_access_patient(auth.uid(), patient_id)
  OR assigned_designer = auth.uid()
  OR assigned_technician = auth.uid()
);