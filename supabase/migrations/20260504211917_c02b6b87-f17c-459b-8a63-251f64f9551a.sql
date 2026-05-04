ALTER TABLE public.procedure_records ADD COLUMN IF NOT EXISTS preset_id uuid REFERENCES public.presets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_procedure_records_preset_id ON public.procedure_records(preset_id);

-- Backfill from procedure_code where possible
UPDATE public.procedure_records pr
SET preset_id = p.id
FROM public.presets p
WHERE pr.preset_id IS NULL
  AND pr.procedure_code IS NOT NULL
  AND p.code IS NOT NULL
  AND lower(pr.procedure_code) = lower(p.code)
  AND p.type IN ('procedure','fee','item');