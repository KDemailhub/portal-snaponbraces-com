
-- Consolidate consent flow on patient_consents
ALTER TABLE public.patient_consents
  ADD COLUMN IF NOT EXISTS fields_response jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS body_html_snapshot text,
  ADD COLUMN IF NOT EXISTS author_id uuid,
  ADD COLUMN IF NOT EXISTS printed_by uuid,
  ADD COLUMN IF NOT EXISTS printed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Keep updated_at fresh
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS trg_patient_consents_updated_at ON public.patient_consents;
CREATE TRIGGER trg_patient_consents_updated_at
  BEFORE UPDATE ON public.patient_consents
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Allow author or admin to delete an unsigned, unprinted draft they own
DROP POLICY IF EXISTS "Author can delete own unsaved draft" ON public.patient_consents;
CREATE POLICY "Author can delete own unsaved draft"
  ON public.patient_consents FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND signed_at IS NULL
    AND printed_at IS NULL
    AND (author_id = auth.uid() OR has_role(auth.uid(), 'admin'))
  );

-- Retire the duplicate consent_drafts table (no rows present)
DROP TABLE IF EXISTS public.consent_drafts CASCADE;
