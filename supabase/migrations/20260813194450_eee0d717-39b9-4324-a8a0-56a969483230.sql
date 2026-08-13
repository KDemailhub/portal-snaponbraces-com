-- Patient portal photos: uploads must target a patient the caller can access
DROP POLICY IF EXISTS ppp_staff_write ON storage.objects;

CREATE POLICY ppp_staff_write
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'patient-portal-photos'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.can_access_storage_path(auth.uid(), name)
  )
);

-- Product images: staff-only writes
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('INSERT','UPDATE','DELETE')
      AND coalesce(qual,'') || coalesce(with_check,'') LIKE '%product-images%'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', p.policyname);
  END LOOP;
END $$;

CREATE POLICY product_images_staff_insert
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'product-images'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'accounts')
    OR public.has_role(auth.uid(), 'receptionist')
    OR public.has_role(auth.uid(), 'sales')
  )
);

CREATE POLICY product_images_staff_update
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'product-images'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'accounts')
    OR public.has_role(auth.uid(), 'receptionist')
    OR public.has_role(auth.uid(), 'sales')
  )
);

CREATE POLICY product_images_staff_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'product-images'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'accounts')
    OR public.has_role(auth.uid(), 'receptionist')
    OR public.has_role(auth.uid(), 'sales')
  )
);