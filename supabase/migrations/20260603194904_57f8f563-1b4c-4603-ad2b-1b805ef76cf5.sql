
-- asset_links: many-to-many join so the same asset can appear under
-- multiple modules (message, plan, patient, expense, …) without duplicating
-- the physical file. Owner of the file remains assets.related_id; this is
-- additive context.
CREATE TABLE public.asset_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  related_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (asset_id, related_id)
);

CREATE INDEX idx_asset_links_related ON public.asset_links(related_id);
CREATE INDEX idx_asset_links_asset ON public.asset_links(asset_id);

GRANT SELECT, INSERT, DELETE ON public.asset_links TO authenticated;
GRANT ALL ON public.asset_links TO service_role;

ALTER TABLE public.asset_links ENABLE ROW LEVEL SECURITY;

-- Read: anyone who can read the underlying asset can see its links.
CREATE POLICY "Read asset_links via parent asset" ON public.asset_links
  FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::text) OR EXISTS (
      SELECT 1 FROM public.assets a
      WHERE a.id = asset_links.asset_id
        AND (
          has_role(auth.uid(), 'admin'::text)
          OR (a.case_id IS NOT NULL AND can_access_patient(auth.uid(), a.case_id))
          OR (a.case_id IS NULL AND (
            has_role(auth.uid(), 'coordinator'::text)
            OR has_role(auth.uid(), 'doctor'::text)
            OR has_role(auth.uid(), 'clinical'::text)
            OR has_role(auth.uid(), 'production'::text)
            OR has_role(auth.uid(), 'dispatch'::text)
            OR has_role(auth.uid(), 'designer'::text)
            OR has_role(auth.uid(), 'customer_agent'::text)
            OR has_role(auth.uid(), 'accounts'::text)
          ))
        )
    )
  );

-- Insert: only authenticated users who can read the asset; created_by must be self.
CREATE POLICY "Insert asset_links by asset readers" ON public.asset_links
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid() AND EXISTS (
      SELECT 1 FROM public.assets a
      WHERE a.id = asset_links.asset_id
        AND (
          has_role(auth.uid(), 'admin'::text)
          OR (a.case_id IS NOT NULL AND can_access_patient(auth.uid(), a.case_id))
          OR a.case_id IS NULL
        )
    )
  );

-- Delete: creator or admin.
CREATE POLICY "Delete asset_links" ON public.asset_links
  FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR has_role(auth.uid(), 'admin'::text));
