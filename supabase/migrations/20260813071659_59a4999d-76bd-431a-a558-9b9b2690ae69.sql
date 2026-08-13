-- 1. Scope / purpose / org columns on knowledge documents
ALTER TABLE public.kb_documents
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'role',
  ADD COLUMN IF NOT EXISTS purposes text[] NOT NULL DEFAULT ARRAY['reference']::text[],
  ADD COLUMN IF NOT EXISTS org_scope text;

CREATE INDEX IF NOT EXISTS idx_kb_documents_scope ON public.kb_documents(scope);
CREATE INDEX IF NOT EXISTS idx_kb_documents_purposes ON public.kb_documents USING GIN(purposes);

CREATE OR REPLACE FUNCTION public.kb_documents_validate_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.scope NOT IN ('global','role','org','public') THEN
    RAISE EXCEPTION 'invalid kb scope: %', NEW.scope;
  END IF;
  IF NEW.scope = 'global' THEN
    NEW.visible_roles := ARRAY['admin']::text[];
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_kb_documents_validate_scope ON public.kb_documents;
CREATE TRIGGER trg_kb_documents_validate_scope
  BEFORE INSERT OR UPDATE ON public.kb_documents
  FOR EACH ROW EXECUTE FUNCTION public.kb_documents_validate_scope();

-- 2. Tighten reads: global docs are admin-only, never surfaced to other roles
DROP POLICY IF EXISTS "Role-scoped read kb_documents" ON public.kb_documents;
CREATE POLICY "Role-scoped read kb_documents"
  ON public.kb_documents FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin')
    OR (
      scope <> 'global'
      AND (
        'all' = ANY(visible_roles)
        OR EXISTS (
          SELECT 1 FROM public.user_roles ur
          WHERE ur.user_id = auth.uid() AND ur.role::text = ANY(visible_roles)
        )
      )
    )
  );

DROP POLICY IF EXISTS "Role-scoped read kb_chunks" ON public.kb_chunks;
CREATE POLICY "Role-scoped read kb_chunks"
  ON public.kb_chunks FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.kb_documents d
      WHERE d.id = kb_chunks.doc_id
        AND (
          has_role(auth.uid(), 'admin')
          OR (
            d.scope <> 'global'
            AND (
              'all' = ANY(d.visible_roles)
              OR EXISTS (
                SELECT 1 FROM public.user_roles ur
                WHERE ur.user_id = auth.uid() AND ur.role::text = ANY(d.visible_roles)
              )
            )
          )
        )
    )
  );

-- 3. Admin-curated lexicon used to repair voice transcripts
CREATE TABLE IF NOT EXISTS public.kb_lexicon (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term text NOT NULL,
  spoken_variants text[] NOT NULL DEFAULT ARRAY[]::text[],
  category text NOT NULL DEFAULT 'general',
  note text,
  scope text NOT NULL DEFAULT 'global',
  visible_roles text[] NOT NULL DEFAULT ARRAY['all']::text[],
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_lexicon TO authenticated;
GRANT ALL ON public.kb_lexicon TO service_role;

ALTER TABLE public.kb_lexicon ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage kb_lexicon"
  ON public.kb_lexicon FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Role-scoped read kb_lexicon"
  ON public.kb_lexicon FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin')
    OR (
      active
      AND scope <> 'global'
      AND (
        'all' = ANY(visible_roles)
        OR EXISTS (
          SELECT 1 FROM public.user_roles ur
          WHERE ur.user_id = auth.uid() AND ur.role::text = ANY(visible_roles)
        )
      )
    )
  );

CREATE INDEX IF NOT EXISTS idx_kb_lexicon_active ON public.kb_lexicon(active);

CREATE TRIGGER update_kb_lexicon_updated_at
  BEFORE UPDATE ON public.kb_lexicon
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();