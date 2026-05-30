-- Safe lockdown of patient-portal-photos bucket.
-- Bucket remains PUBLIC so existing getPublicUrl() reads (share links,
-- aligner confirmation, staff previews) keep working unchanged. We only
-- (a) drop a redundant wide-open SELECT policy that adds no protection,
-- (b) tighten anon uploads so they must land under a UUID-prefixed folder
--     (matching how PatientPortalPublic and aligner-confirm-token build paths).

DROP POLICY IF EXISTS patient_portal_photos_object_read ON storage.objects;

DROP POLICY IF EXISTS ppp_patient_link_upload ON storage.objects;
CREATE POLICY ppp_patient_link_upload
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (
  bucket_id = 'patient-portal-photos'
  AND name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/.+'
);
