-- Restore plan media assets that the buggy soft-delete had wiped.
-- Limit scope to rows whose related_id is still referenced by at least one
-- live plan_section media_key for the same patient.
WITH live_keys AS (
  SELECT DISTINCT ph.patient_id, ('media:' || (ps.data_json->>'media_key')) AS ref
  FROM public.phases ph
  JOIN public.treatment_plans tp ON tp.phase_id = ph.id
  JOIN public.plan_sections ps ON ps.plan_id = tp.id
  WHERE ps.data_json ? 'media_key'
)
UPDATE public.assets a
SET is_deleted = false
FROM live_keys lk
WHERE a.is_deleted = true
  AND a.case_id = lk.patient_id
  AND a.related_id = lk.ref;