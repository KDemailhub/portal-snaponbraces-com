-- case-files: remove the two broad own-folder policies; access helper policies remain the single path (the helper already permits a user's own first-segment folder and admins).
DROP POLICY IF EXISTS "Users can upload to own folder" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own files or admin" ON storage.objects;

-- product-images: writes gated by can_manage_catalogue instead of role lists that included client front-desk roles.
DROP POLICY IF EXISTS product_images_staff_insert ON storage.objects;
DROP POLICY IF EXISTS product_images_staff_update ON storage.objects;
DROP POLICY IF EXISTS product_images_staff_delete ON storage.objects;
CREATE POLICY product_images_catalogue_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.can_manage_catalogue(auth.uid()));
CREATE POLICY product_images_catalogue_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'product-images' AND public.can_manage_catalogue(auth.uid()))
  WITH CHECK (bucket_id = 'product-images' AND public.can_manage_catalogue(auth.uid()));
CREATE POLICY product_images_catalogue_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'product-images' AND public.can_manage_catalogue(auth.uid()));