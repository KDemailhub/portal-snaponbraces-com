
-- =============================================
-- 1. NEW TABLE: clinical_findings
-- =============================================
CREATE TABLE public.clinical_findings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  tooth_numbers TEXT[] DEFAULT '{}'::text[],
  finding_description TEXT,
  icd10_codes JSONB DEFAULT '[]'::jsonb,
  severity TEXT DEFAULT 'moderate',
  status TEXT DEFAULT 'active',
  clinical_note_id UUID,
  attachments JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

ALTER TABLE public.clinical_findings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full clinical_findings"
ON public.clinical_findings FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Provider manage own findings"
ON public.clinical_findings FOR ALL TO authenticated
USING (provider_id = auth.uid()) WITH CHECK (provider_id = auth.uid());

CREATE POLICY "Staff read findings"
ON public.clinical_findings FOR SELECT TO authenticated
USING (can_access_patient(auth.uid(), patient_id));

-- =============================================
-- 2. NEW TABLE: treatment_plan_options
-- =============================================
CREATE TABLE public.treatment_plan_options (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_id UUID NOT NULL,
  finding_ids JSONB DEFAULT '[]'::jsonb,
  option_name TEXT NOT NULL,
  description TEXT,
  procedures JSONB DEFAULT '[]'::jsonb,
  total_estimate NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'proposed',
  finalized_at TIMESTAMPTZ,
  finalized_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

ALTER TABLE public.treatment_plan_options ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full treatment_plan_options"
ON public.treatment_plan_options FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Provider manage own plan options"
ON public.treatment_plan_options FOR ALL TO authenticated
USING (created_by = auth.uid()) WITH CHECK (created_by = auth.uid());

CREATE POLICY "Staff read plan options"
ON public.treatment_plan_options FOR SELECT TO authenticated
USING (can_access_patient(auth.uid(), patient_id));

-- =============================================
-- 3. NEW TABLE: edit_history
-- =============================================
CREATE TABLE public.edit_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  field_name TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  edited_by UUID NOT NULL,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.edit_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin read all edit_history"
ON public.edit_history FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Provider read own edit_history"
ON public.edit_history FOR SELECT TO authenticated
USING (edited_by = auth.uid());

CREATE POLICY "Authenticated insert edit_history"
ON public.edit_history FOR INSERT TO authenticated
WITH CHECK (edited_by = auth.uid() OR has_role(auth.uid(), 'admin'));

CREATE INDEX idx_edit_history_entity ON public.edit_history (entity_type, entity_id);

-- =============================================
-- 4. ALTER procedure_records
-- =============================================
ALTER TABLE public.procedure_records
  ADD COLUMN IF NOT EXISTS finding_id UUID,
  ADD COLUMN IF NOT EXISTS treatment_option_id UUID,
  ADD COLUMN IF NOT EXISTS billing_status TEXT DEFAULT 'unbilled',
  ADD COLUMN IF NOT EXISTS completed_by UUID,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- =============================================
-- 5. ALTER patient_consents
-- =============================================
ALTER TABLE public.patient_consents
  ADD COLUMN IF NOT EXISTS treatment_option_id UUID,
  ADD COLUMN IF NOT EXISTS editable_html TEXT;

-- =============================================
-- 6. ALTER appointments
-- =============================================
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS treatment_option_id UUID,
  ADD COLUMN IF NOT EXISTS procedure_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS provider_name TEXT;
