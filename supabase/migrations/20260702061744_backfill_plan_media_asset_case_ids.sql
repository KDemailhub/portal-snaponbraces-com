-- Backfill project scoping for plan-section media assets created before
-- plan uploads passed the project/case id into the unified assets table.
-- This makes media visible when an admin/user opens that project, without
-- changing the existing storage object or share-link behaviour.

UPDATE public.assets a
SET
  case_id = ph.patient_id,
  related_id = COALESCE(a.related_id, 'media:' || (ps.data_json->>'media_key')),
  category = COALESCE(NULLIF(a.category, ''), 'Plan Section'),
  tags = (
    SELECT ARRAY(
      SELECT DISTINCT unnest(
        COALESCE(a.tags, ARRAY[]::text[])
        || ARRAY['plan', ps.section_type, 'plan:' || ps.plan_id::text]
      )
    )
  )
FROM public.plan_sections ps
JOIN public.treatment_plans tp ON tp.id = ps.plan_id
JOIN public.phases ph ON ph.id = tp.phase_id
WHERE ph.patient_id IS NOT NULL
  AND COALESCE(a.is_deleted, false) = false
  AND (
    a.file_url = ps.file_url
    OR split_part(split_part(a.file_url, '/case-files/', 2), '?', 1) = ps.data_json->>'storage_path'
    OR split_part(split_part(a.file_url, '/case-files/', 2), '?', 1) = split_part(split_part(ps.file_url, '/case-files/', 2), '?', 1)
  )
  AND (a.case_id IS NULL OR a.case_id = ph.patient_id);

-- For older assets that were only linked through asset_links(plan:<id>), attach
-- the same project id so Global Assets and the project Assets tab can fetch them
-- by case_id without a costly link traversal on every project open.
UPDATE public.assets a
SET
  case_id = ph.patient_id,
  tags = (
    SELECT ARRAY(
      SELECT DISTINCT unnest(
        COALESCE(a.tags, ARRAY[]::text[])
        || ARRAY['plan', 'plan:' || tp.id::text]
      )
    )
  )
FROM public.asset_links al
JOIN public.treatment_plans tp ON al.related_id = 'plan:' || tp.id::text
JOIN public.phases ph ON ph.id = tp.phase_id
WHERE al.asset_id = a.id
  AND ph.patient_id IS NOT NULL
  AND COALESCE(a.is_deleted, false) = false
  AND (a.case_id IS NULL OR a.case_id = ph.patient_id);
