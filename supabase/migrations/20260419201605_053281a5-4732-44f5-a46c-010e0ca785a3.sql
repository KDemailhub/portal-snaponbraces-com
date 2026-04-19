-- Tighten agent_alerts INSERT
DROP POLICY IF EXISTS "Authenticated can insert agent_alerts" ON public.agent_alerts;

CREATE POLICY "Admins insert agent_alerts"
  ON public.agent_alerts FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Tighten kb-assets storage upload (must specify scoped check, not WITH CHECK true)
DROP POLICY IF EXISTS "Users upload to own kb-assets folder" ON storage.objects;

CREATE POLICY "Users upload to own kb-assets folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'kb-assets'
    AND (
      public.has_role(auth.uid(), 'admin')
      OR auth.uid()::text = (storage.foldername(name))[1]
    )
  );