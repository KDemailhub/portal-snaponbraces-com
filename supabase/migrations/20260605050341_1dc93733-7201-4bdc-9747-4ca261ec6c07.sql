
INSERT INTO public.assets (case_id, file_url, file_type, original_name, tags, uploaded_by, created_at)
SELECT ph.patient_id, ps.file_url,
  CASE ps.section_type WHEN 'image' THEN 'image/*' WHEN 'video' THEN 'video/*' WHEN 'audio' THEN 'audio/*' ELSE 'application/octet-stream' END,
  COALESCE(NULLIF(ps.caption, ''), 'Plan ' || ps.section_type),
  ARRAY['plan-section', ps.section_type]::text[], NULL, ps.created_at
FROM public.plan_sections ps
JOIN public.treatment_plans tp ON tp.id = ps.plan_id
JOIN public.phases ph ON ph.id = tp.phase_id
WHERE ps.file_url IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.file_url = ps.file_url);

INSERT INTO public.assets (case_id, file_url, file_type, original_name, tags, uploaded_by, created_at)
SELECT pcr.patient_id, pcr.file_url,
  COALESCE(pcr.mime_type, 'application/octet-stream'),
  COALESCE(NULLIF(pcr.title, ''), 'Companion record'),
  ARRAY['companion', COALESCE(pcr.kind, 'record')]::text[],
  pcr.shared_by, pcr.shared_at
FROM public.patient_companion_records pcr
WHERE pcr.file_url IS NOT NULL AND pcr.revoked_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.file_url = pcr.file_url);

INSERT INTO public.assets (case_id, file_url, file_type, original_name, tags, uploaded_by, created_at)
SELECT app.patient_id, app.file_url, 'image/*',
  COALESCE(NULLIF(app.caption, ''), 'Stage ' || app.stage_no || ' progress'),
  ARRAY['progress','aligner', COALESCE(app.source,'progress')]::text[],
  app.uploaded_by, app.created_at
FROM public.aligner_progress_photos app
WHERE app.file_url IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.file_url = app.file_url);

INSERT INTO public.assets (case_id, file_url, file_type, original_name, tags, uploaded_by, created_at)
SELECT cr.patient_id, csa.file_url,
  COALESCE(csa.file_type, 'application/octet-stream'),
  COALESCE(NULLIF(csa.file_name, ''), 'Case attachment'),
  ARRAY['case_request_attachment']::text[],
  csa.uploaded_by, csa.created_at
FROM public.case_service_attachments csa
JOIN public.case_requests cr ON cr.id = csa.case_request_id
WHERE csa.file_url IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.file_url = csa.file_url);

INSERT INTO public.assets (case_id, file_url, file_type, file_size, original_name, tags, uploaded_by, created_at)
SELECT NULL, qca.file_url,
  COALESCE(qca.file_type, 'application/octet-stream'),
  qca.file_size,
  COALESCE(NULLIF(qca.file_name, ''), 'Quick capture'),
  ARRAY['quick-capture']::text[],
  qc.user_id, qca.created_at
FROM public.quick_capture_attachments qca
JOIN public.quick_captures qc ON qc.id = qca.capture_id
WHERE qca.file_url IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.file_url = qca.file_url);
