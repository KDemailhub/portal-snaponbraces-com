-- J.5: Unify ICD-10 source — backfill all clinical_codes (icd10) into presets so
-- PresetForms (admin) and ICD10Picker (clinical) read from the same canonical table.
INSERT INTO public.presets (name, type, category, subcategory, code, description, applicable_modules, mappings, active)
SELECT
  cc.description AS name,
  'icd10'        AS type,
  'icd10'        AS category,
  cc.subcategory,
  cc.code,
  cc.description,
  ARRAY['clinical']::text[] AS applicable_modules,
  jsonb_build_object('is_common', cc.is_common) AS mappings,
  true AS active
FROM public.clinical_codes cc
WHERE cc.category = 'icd10'
  AND NOT EXISTS (
    SELECT 1 FROM public.presets p
    WHERE p.type = 'icd10' AND p.code = cc.code
  );

-- Ensure every existing icd10 preset is tagged for the clinical module.
UPDATE public.presets
SET applicable_modules = (
  SELECT array_agg(DISTINCT m) FROM unnest(applicable_modules || ARRAY['clinical']::text[]) AS m
)
WHERE type = 'icd10'
  AND NOT ('clinical' = ANY(applicable_modules));

-- Backfill applicable_modules for other seeded preset types so module-scoped
-- pickers stop hiding rows that previously had an empty modules array.
UPDATE public.presets SET applicable_modules = (
  SELECT array_agg(DISTINCT m) FROM unnest(applicable_modules || ARRAY['clinical','financial']::text[]) m
) WHERE type = 'procedure' AND NOT ('clinical' = ANY(applicable_modules));

UPDATE public.presets SET applicable_modules = (
  SELECT array_agg(DISTINCT m) FROM unnest(applicable_modules || ARRAY['production']::text[]) m
) WHERE type = 'material' AND NOT ('production' = ANY(applicable_modules));

UPDATE public.presets SET applicable_modules = (
  SELECT array_agg(DISTINCT m) FROM unnest(applicable_modules || ARRAY['expense','financial']::text[]) m
) WHERE type = 'expense' AND NOT ('expense' = ANY(applicable_modules));

UPDATE public.presets SET applicable_modules = (
  SELECT array_agg(DISTINCT m) FROM unnest(applicable_modules || ARRAY['financial']::text[]) m
) WHERE type IN ('fee','discount','tax','item','service') AND NOT ('financial' = ANY(applicable_modules));