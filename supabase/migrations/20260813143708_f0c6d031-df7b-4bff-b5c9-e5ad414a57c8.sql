-- Anonymous patients now upload via the token-gated portal-photo-upload server
-- function (service role). Direct anon writes are no longer needed.
DROP POLICY IF EXISTS ppp_patient_link_upload ON storage.objects;