
-- Phase 1: Add specialty_group to presets
ALTER TABLE public.presets
  ADD COLUMN IF NOT EXISTS specialty_group text;

CREATE INDEX IF NOT EXISTS idx_presets_specialty_group ON public.presets(specialty_group) WHERE specialty_group IS NOT NULL;

-- Phase 3 foundation: consent_drafts table
CREATE TABLE IF NOT EXISTS public.consent_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  template_id uuid REFERENCES public.consent_templates(id) ON DELETE SET NULL,
  title text NOT NULL,
  html text NOT NULL,
  placeholders_resolved jsonb DEFAULT '{}'::jsonb,
  printed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  printed_at timestamptz NOT NULL DEFAULT now(),
  ledger_note_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.consent_drafts TO authenticated;
GRANT ALL ON public.consent_drafts TO service_role;

ALTER TABLE public.consent_drafts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff with patient access can view consent drafts"
  ON public.consent_drafts FOR SELECT
  TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff with patient access can create consent drafts"
  ON public.consent_drafts FOR INSERT
  TO authenticated
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff with patient access can update consent drafts"
  ON public.consent_drafts FOR UPDATE
  TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admin can delete consent drafts"
  ON public.consent_drafts FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER trg_consent_drafts_updated_at
  BEFORE UPDATE ON public.consent_drafts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_consent_drafts_patient ON public.consent_drafts(patient_id, printed_at DESC);
