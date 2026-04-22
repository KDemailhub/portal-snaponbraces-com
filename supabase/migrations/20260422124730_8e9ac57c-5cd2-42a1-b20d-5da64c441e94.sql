ALTER TABLE public.presets
  ADD COLUMN IF NOT EXISTS subcategory text,
  ADD COLUMN IF NOT EXISTS applies_to jsonb DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_presets_category_subcategory ON public.presets(category, subcategory);
CREATE INDEX IF NOT EXISTS idx_clinical_codes_category_common ON public.clinical_codes(category, is_common);