
-- Phase D: Production batches + card history view
CREATE TABLE IF NOT EXISTS public.production_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid REFERENCES public.treatment_plans(id) ON DELETE CASCADE,
  patient_id uuid REFERENCES public.patients(id) ON DELETE CASCADE,
  jaw text NOT NULL CHECK (jaw IN ('upper','lower','both')),
  planned_count integer NOT NULL DEFAULT 0,
  produced_count integer NOT NULL DEFAULT 0,
  dispatched_count integer NOT NULL DEFAULT 0,
  batch_no integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'planned',
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prod_batches_plan ON public.production_batches(plan_id);
CREATE INDEX IF NOT EXISTS idx_prod_batches_patient ON public.production_batches(patient_id);

ALTER TABLE public.production_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "prod_batches_select" ON public.production_batches
  FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin') OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "prod_batches_insert" ON public.production_batches
  FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(),'admin') OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "prod_batches_update" ON public.production_batches
  FOR UPDATE TO authenticated
  USING (has_role(auth.uid(),'admin') OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "prod_batches_delete" ON public.production_batches
  FOR DELETE TO authenticated
  USING (has_role(auth.uid(),'admin'));

CREATE TRIGGER trg_prod_batches_updated_at
  BEFORE UPDATE ON public.production_batches
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Add batch reference (uuid) — keep existing text column for back-compat
ALTER TABLE public.production_jobs ADD COLUMN IF NOT EXISTS production_batch_id uuid REFERENCES public.production_batches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_prod_jobs_batch ON public.production_jobs(production_batch_id);

-- Card history view: walks entity_links for ancestry/descendants
CREATE OR REPLACE VIEW public.v_card_history AS
SELECT
  el.from_kind AS entity_kind,
  el.from_id   AS entity_id,
  jsonb_agg(jsonb_build_object(
    'direction','out',
    'rel', el.rel_type,
    'kind', el.to_kind,
    'id', el.to_id,
    'at', el.created_at
  ) ORDER BY el.created_at) AS hops
FROM public.entity_links el
GROUP BY el.from_kind, el.from_id
UNION ALL
SELECT
  el.to_kind AS entity_kind,
  el.to_id   AS entity_id,
  jsonb_agg(jsonb_build_object(
    'direction','in',
    'rel', el.rel_type,
    'kind', el.from_kind,
    'id', el.from_id,
    'at', el.created_at
  ) ORDER BY el.created_at) AS hops
FROM public.entity_links el
GROUP BY el.to_kind, el.to_id;

ALTER PUBLICATION supabase_realtime ADD TABLE public.production_batches;
