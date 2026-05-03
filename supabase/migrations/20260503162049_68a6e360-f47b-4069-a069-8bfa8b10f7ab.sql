DROP POLICY IF EXISTS "ppp_patient_link_upload" ON storage.objects;
CREATE POLICY "ppp_patient_link_upload"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'patient-portal-photos' AND name <> '');