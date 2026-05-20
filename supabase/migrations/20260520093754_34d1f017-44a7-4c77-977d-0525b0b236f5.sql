-- Step 1: Backfill plan_sections.data_json->storage_path from existing file_url / assets
UPDATE plan_sections ps
SET data_json = jsonb_set(
  COALESCE(ps.data_json, '{}'::jsonb),
  '{storage_path}',
  to_jsonb(
    regexp_replace(
      regexp_replace(ps.file_url, '^.*/object/(?:public|sign)/case-files/', ''),
      '\?.*$', ''
    )
  )
)
WHERE ps.section_type IN ('image','video','audio')
  AND ps.file_url ~ '/object/(public|sign)/case-files/'
  AND NOT (ps.data_json ? 'storage_path');

-- Second pass: derive storage_path from assets table for sections where file_url is null but media_key is set
UPDATE plan_sections ps
SET data_json = jsonb_set(
  COALESCE(ps.data_json, '{}'::jsonb),
  '{storage_path}',
  to_jsonb(
    regexp_replace(
      regexp_replace(a.file_url, '^.*/object/(?:public|sign)/case-files/', ''),
      '\?.*$', ''
    )
  )
),
file_url = COALESCE(NULLIF(ps.file_url,''), a.file_url)
FROM assets a
WHERE ps.section_type IN ('image','video','audio')
  AND ps.data_json ? 'media_key'
  AND a.related_id = 'media:' || (ps.data_json->>'media_key')
  AND a.file_url ~ '/object/(public|sign)/case-files/'
  AND NOT (ps.data_json ? 'storage_path');