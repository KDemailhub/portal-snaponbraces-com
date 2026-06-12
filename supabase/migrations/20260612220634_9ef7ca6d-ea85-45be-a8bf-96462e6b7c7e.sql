
CREATE TABLE IF NOT EXISTS public.visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  provider_id uuid,
  plan_id uuid,
  visit_date timestamptz NOT NULL DEFAULT now(),
  purpose_icd10 jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text,
  status text NOT NULL DEFAULT 'in_progress',
  forwarded_invoice_id uuid,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.visits TO authenticated;
GRANT ALL ON public.visits TO service_role;

ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Visits select"
ON public.visits FOR SELECT TO authenticated
USING (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Visits insert"
ON public.visits FOR INSERT TO authenticated
WITH CHECK (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Visits update"
ON public.visits FOR UPDATE TO authenticated
USING (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Visits delete"
ON public.visits FOR DELETE TO authenticated
USING (public.can_access_patient(auth.uid(), patient_id) OR public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_visits_patient ON public.visits (patient_id, visit_date DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_visits_provider ON public.visits (provider_id) WHERE is_deleted = false;

CREATE TRIGGER trg_visits_updated_at
BEFORE UPDATE ON public.visits
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.procedure_records ADD COLUMN IF NOT EXISTS visit_id uuid;
CREATE INDEX IF NOT EXISTS idx_procedure_records_visit ON public.procedure_records (visit_id) WHERE visit_id IS NOT NULL;
