ALTER TABLE public.plan_sections ADD COLUMN IF NOT EXISTS element_id uuid NULL;
CREATE INDEX IF NOT EXISTS plan_sections_element_id_idx ON public.plan_sections (element_id);