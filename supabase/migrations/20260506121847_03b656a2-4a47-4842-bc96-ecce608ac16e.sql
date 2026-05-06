
ALTER TABLE public.kb_documents
  ADD COLUMN IF NOT EXISTS visible_roles text[] NOT NULL DEFAULT ARRAY['all']::text[],
  ADD COLUMN IF NOT EXISTS module_tag text NOT NULL DEFAULT 'general';

CREATE INDEX IF NOT EXISTS idx_kb_documents_module_tag ON public.kb_documents(module_tag);
CREATE INDEX IF NOT EXISTS idx_kb_documents_visible_roles ON public.kb_documents USING GIN(visible_roles);

-- Tighten read policy: a user can read a doc iff visible_roles contains 'all',
-- their role, OR they are admin.
DROP POLICY IF EXISTS "Authenticated read kb_documents" ON public.kb_documents;
CREATE POLICY "Role-scoped read kb_documents"
  ON public.kb_documents FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin')
    OR 'all' = ANY(visible_roles)
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role::text = ANY(visible_roles)
    )
  );

-- kb_chunks read derives from doc visibility
DROP POLICY IF EXISTS "Authenticated read kb_chunks" ON public.kb_chunks;
CREATE POLICY "Role-scoped read kb_chunks"
  ON public.kb_chunks FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.kb_documents d
      WHERE d.id = kb_chunks.doc_id
        AND (
          has_role(auth.uid(), 'admin')
          OR 'all' = ANY(d.visible_roles)
          OR EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE ur.user_id = auth.uid() AND ur.role::text = ANY(d.visible_roles)
          )
        )
    )
  );
