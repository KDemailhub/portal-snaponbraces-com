
-- Make case_id nullable to support general/direct messages
ALTER TABLE public.communications ALTER COLUMN case_id DROP NOT NULL;

-- Add subject for direct message threads
ALTER TABLE public.communications ADD COLUMN subject text;

-- Add recipient_ids to track who should see general messages
ALTER TABLE public.communications ADD COLUMN recipient_ids jsonb;

-- Drop and recreate the SELECT policy to include direct messages
DROP POLICY IF EXISTS "Users can read accessible communications" ON public.communications;
CREATE POLICY "Users can read accessible communications"
ON public.communications
FOR SELECT
TO authenticated
USING (
  has_role(auth.uid(), 'admin'::text)
  OR (sender_id = auth.uid())
  OR ((case_id IS NOT NULL) AND can_access_patient(auth.uid(), case_id))
  OR ((case_id IS NULL) AND (recipient_ids IS NOT NULL) AND (recipient_ids ? (auth.uid())::text))
);

-- Drop and recreate INSERT policy to allow direct messages
DROP POLICY IF EXISTS "Authenticated can insert communications" ON public.communications;
CREATE POLICY "Authenticated can insert communications"
ON public.communications
FOR INSERT
TO authenticated
WITH CHECK (
  (sender_id = auth.uid()) OR has_role(auth.uid(), 'admin'::text)
);
