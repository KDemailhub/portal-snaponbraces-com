-- ============================================================
-- Governed Knowledge Base + internal Knowledge Engine boundary
-- ============================================================

-- 1. Governance columns on kb_documents ----------------------
ALTER TABLE public.kb_documents
  ADD COLUMN IF NOT EXISTS content_type text NOT NULL DEFAULT 'reference',
  ADD COLUMN IF NOT EXISTS uses text[] NOT NULL DEFAULT ARRAY['reference_answer']::text[],
  ADD COLUMN IF NOT EXISTS publication_state text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS version text NOT NULL DEFAULT '1.0',
  ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT 'global',
  ADD COLUMN IF NOT EXISTS owner_user_id uuid,
  ADD COLUMN IF NOT EXISTS reviewer_user_id uuid,
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS review_due date,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS submitted_by uuid,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_by uuid,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid,
  ADD COLUMN IF NOT EXISTS superseded_by uuid REFERENCES public.kb_documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS decision_reason text,
  ADD COLUMN IF NOT EXISTS storage_bucket text,
  ADD COLUMN IF NOT EXISTS storage_path text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kb_documents_content_type_chk') THEN
    ALTER TABLE public.kb_documents ADD CONSTRAINT kb_documents_content_type_chk
      CHECK (content_type IN ('reference','user_guide','policy','clinical_reference','help'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kb_documents_pubstate_chk') THEN
    ALTER TABLE public.kb_documents ADD CONSTRAINT kb_documents_pubstate_chk
      CHECK (publication_state IN ('draft','submitted','approved','published','rejected','superseded','archived'));
  END IF;
END $$;

-- 2. Backfill: keep everything that works today working ------
UPDATE public.kb_documents
   SET uses = CASE
         WHEN purposes && ARRAY['clinical_suggest']::text[]
           THEN ARRAY['reference_answer','clinical_reference']::text[]
         ELSE ARRAY['reference_answer']::text[]
       END
 WHERE uses = ARRAY['reference_answer']::text[];

UPDATE public.kb_documents
   SET publication_state = CASE WHEN status = 'ready' THEN 'published' ELSE 'draft' END,
       published_at      = CASE WHEN status = 'ready' THEN COALESCE(processed_at, created_at) ELSE NULL END,
       effective_from    = COALESCE(effective_from, created_at::date),
       owner_user_id     = COALESCE(owner_user_id, uploaded_by)
 WHERE publication_state = 'draft';

-- Internal-prompt material must never sit in the citable library.
UPDATE public.kb_documents
   SET publication_state = 'archived',
       archived_at = now(),
       decision_reason = 'Reclassified: internal guidance now lives in kb_internal_guidance'
 WHERE purposes && ARRAY['prompt_context']::text[];

-- 3. Internal AI guidance — separate, never citable ----------
CREATE TABLE IF NOT EXISTS public.kb_internal_guidance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  guidance_kind text NOT NULL DEFAULT 'prompt',
  module_tag text NOT NULL DEFAULT 'general',
  region text NOT NULL DEFAULT 'global',
  environment text NOT NULL DEFAULT 'production',
  body text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft',
  owner_user_id uuid,
  reviewer_user_id uuid,
  activated_at timestamptz,
  activated_by uuid,
  retired_at timestamptz,
  retired_by uuid,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kb_internal_guidance_kind_chk
    CHECK (guidance_kind IN ('prompt','extraction','classification','transcript_repair','safety','routing','model_behaviour')),
  CONSTRAINT kb_internal_guidance_status_chk
    CHECK (status IN ('draft','active','retired')),
  CONSTRAINT kb_internal_guidance_env_chk
    CHECK (environment IN ('production','testing'))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_internal_guidance TO authenticated;
GRANT ALL ON public.kb_internal_guidance TO service_role;
ALTER TABLE public.kb_internal_guidance ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_admin_internal_ai(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _user IS NOT NULL AND (
    public.has_role(_user, 'admin')
    OR public.has_permission(_user, 'knowledge', 'administer', 'internal_ai')
  )
$$;

DROP POLICY IF EXISTS "Internal AI admins manage guidance" ON public.kb_internal_guidance;
CREATE POLICY "Internal AI admins manage guidance"
  ON public.kb_internal_guidance FOR ALL TO authenticated
  USING (public.can_admin_internal_ai(auth.uid()))
  WITH CHECK (public.can_admin_internal_ai(auth.uid()));

CREATE INDEX IF NOT EXISTS kb_internal_guidance_active_idx
  ON public.kb_internal_guidance (status, module_tag, guidance_kind);

-- 4. Append-only knowledge history ---------------------------
CREATE TABLE IF NOT EXISTS public.kb_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id uuid REFERENCES public.kb_documents(id) ON DELETE SET NULL,
  guidance_id uuid REFERENCES public.kb_internal_guidance(id) ON DELETE SET NULL,
  action text NOT NULL,
  actor_id uuid,
  from_state text,
  to_state text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.kb_history TO authenticated;
GRANT ALL ON public.kb_history TO service_role;
ALTER TABLE public.kb_history ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_knowledge(_user uuid, _org uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _user IS NOT NULL AND (
    public.has_permission(_user, 'knowledge', 'administer', NULL::text, _org)
    OR public.has_permission(_user, 'knowledge', 'approve',   NULL::text, _org)
    OR public.has_permission(_user, 'knowledge', 'review',    NULL::text, _org)
    OR public.has_permission(_user, 'knowledge', 'create',    NULL::text, _org)
    OR public.has_permission(_user, 'knowledge', 'edit',      NULL::text, _org)
  )
$$;

DROP POLICY IF EXISTS "Knowledge managers read history" ON public.kb_history;
CREATE POLICY "Knowledge managers read history"
  ON public.kb_history FOR SELECT TO authenticated
  USING (public.can_manage_knowledge(auth.uid()) OR public.can_admin_internal_ai(auth.uid()));

DROP POLICY IF EXISTS "Knowledge managers append history" ON public.kb_history;
CREATE POLICY "Knowledge managers append history"
  ON public.kb_history FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_knowledge(auth.uid()) OR public.can_admin_internal_ai(auth.uid()));

CREATE INDEX IF NOT EXISTS kb_history_doc_idx ON public.kb_history (doc_id, created_at DESC);

-- 5. "Live" test used by every answering path ----------------
CREATE OR REPLACE FUNCTION public.kb_doc_is_live(_doc public.kb_documents)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT _doc.publication_state = 'published'
     AND _doc.status = 'ready'
     AND _doc.archived_at IS NULL
     AND _doc.superseded_by IS NULL
     AND (_doc.effective_from IS NULL OR _doc.effective_from <= CURRENT_DATE)
$$;

-- 6. Reading rules: live for users, full scope for managers --
DROP POLICY IF EXISTS "Role-scoped read kb_documents" ON public.kb_documents;
CREATE POLICY "Role-scoped read kb_documents"
  ON public.kb_documents FOR SELECT TO authenticated
  USING (
    public.can_manage_knowledge(auth.uid(), org_id)
    OR (
      public.kb_doc_is_live(kb_documents)
      AND (org_id IS NULL OR COALESCE(public.org_role_of(auth.uid(), org_id) IS NOT NULL, false)
           OR public.has_role(auth.uid(), 'admin'))
      AND (
        (scope <> 'global' AND (
          'all' = ANY (visible_roles)
          OR EXISTS (SELECT 1 FROM public.user_roles ur
                      WHERE ur.user_id = auth.uid() AND ur.role = ANY (visible_roles))
        ))
        OR EXISTS (
          SELECT 1 FROM public.circle_resources cr
            JOIN public.circles c ON c.id = cr.circle_id AND c.is_deleted = false
           WHERE cr.resource_type = 'kb_document'
             AND cr.resource_id = kb_documents.id
             AND (kb_documents.org_id IS NULL OR kb_documents.org_id = c.org_id)
             AND public.circle_has_member(c.id, auth.uid())
        )
      )
    )
  );

DROP POLICY IF EXISTS "Role-scoped read kb_chunks" ON public.kb_chunks;
CREATE POLICY "Role-scoped read kb_chunks"
  ON public.kb_chunks FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.kb_documents d WHERE d.id = kb_chunks.doc_id
  ));

-- Writes stay with people who hold the matching knowledge right.
DROP POLICY IF EXISTS "Admin or owner insert kb_documents" ON public.kb_documents;
CREATE POLICY "Knowledge contributors insert kb_documents"
  ON public.kb_documents FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      public.has_permission(auth.uid(), 'knowledge', 'create', NULL::text, org_id)
      OR public.has_permission(auth.uid(), 'knowledge', 'administer', NULL::text, org_id)
    )
  );

DROP POLICY IF EXISTS "Admin or owner update kb_documents" ON public.kb_documents;
CREATE POLICY "Knowledge managers update kb_documents"
  ON public.kb_documents FOR UPDATE TO authenticated
  USING (
    public.has_permission(auth.uid(), 'knowledge', 'administer', NULL::text, org_id)
    OR public.has_permission(auth.uid(), 'knowledge', 'approve', NULL::text, org_id)
    OR (
      publication_state IN ('draft','rejected')
      AND (uploaded_by = auth.uid() OR owner_user_id = auth.uid())
      AND public.has_permission(auth.uid(), 'knowledge', 'edit', NULL::text, org_id)
    )
  );

DROP POLICY IF EXISTS "Admins delete kb_documents" ON public.kb_documents;
CREATE POLICY "Knowledge admins delete kb_documents"
  ON public.kb_documents FOR DELETE TO authenticated
  USING (public.has_permission(auth.uid(), 'knowledge', 'administer', NULL::text, org_id));

-- 7. Publication guard: no self-approval, no silent publish --
CREATE OR REPLACE FUNCTION public.kb_documents_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  _actor uuid := auth.uid();
BEGIN
  NEW.updated_at := now();

  IF NEW.purposes && ARRAY['prompt_context']::text[] THEN
    RAISE EXCEPTION 'Internal guidance cannot be stored as a knowledge document';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.publication_state IS DISTINCT FROM OLD.publication_state THEN
    IF NEW.publication_state IN ('approved','published','superseded','rejected','archived')
       AND _actor IS NOT NULL
       AND NOT public.has_role(_actor, 'admin')
       AND NOT public.has_permission(_actor, 'knowledge', 'approve', NULL::text, NEW.org_id)
       AND NOT public.has_permission(_actor, 'knowledge', 'administer', NULL::text, NEW.org_id) THEN
      RAISE EXCEPTION 'Approval rights are required to change publication state';
    END IF;

    IF NEW.publication_state = 'published' AND NEW.status <> 'ready' THEN
      RAISE EXCEPTION 'A document can only be published once its content has been indexed';
    END IF;

    IF NEW.publication_state = 'published' THEN
      NEW.published_at := COALESCE(NEW.published_at, now());
      NEW.published_by := COALESCE(NEW.published_by, _actor);
    END IF;
    IF NEW.publication_state = 'archived' THEN
      NEW.archived_at := COALESCE(NEW.archived_at, now());
      NEW.archived_by := COALESCE(NEW.archived_by, _actor);
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS kb_documents_guard_trg ON public.kb_documents;
CREATE TRIGGER kb_documents_guard_trg
  BEFORE INSERT OR UPDATE ON public.kb_documents
  FOR EACH ROW EXECUTE FUNCTION public.kb_documents_guard();

CREATE INDEX IF NOT EXISTS kb_documents_live_idx
  ON public.kb_documents (publication_state, status, org_id);

-- 8. Permissions the Grid must offer ------------------------
INSERT INTO public.permissions (module, action, resource, description)
VALUES
  ('knowledge','review',NULL,'Review submitted knowledge content'),
  ('knowledge','approve',NULL,'Publish, reject, supersede or archive knowledge'),
  ('knowledge','administer','internal_ai','Manage internal AI guidance and retrieval diagnostics')
ON CONFLICT DO NOTHING;
