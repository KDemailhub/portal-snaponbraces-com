DROP POLICY IF EXISTS "Users upload to own kb-assets folder" ON storage.objects;
CREATE POLICY "Knowledge contributors upload kb-assets"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'kb-assets'
    AND (auth.uid())::text = (storage.foldername(name))[1]
    AND (public.has_role(auth.uid(), 'admin') OR public.can_manage_knowledge(auth.uid(), NULL))
  );
