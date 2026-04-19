-- ============================================================
-- Milestone 1: Bimodal Agentic Foundation (additive only)
-- ============================================================

-- 1. Feature flags ------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_feature_flags (
  name TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT false,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

ALTER TABLE public.app_feature_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read flags"
  ON public.app_feature_flags FOR SELECT
  TO authenticated USING (true);

CREATE POLICY "Admins manage flags"
  ON public.app_feature_flags FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.app_feature_flags (name, enabled, description) VALUES
  ('agentic_v1', false, 'Master switch for the bimodal agentic layer'),
  ('knowledge_engine', false, 'Enables KB ingestion + query UI'),
  ('command_center', false, 'Enables the fluidic /command workspace')
ON CONFLICT (name) DO NOTHING;

-- 2. Agent runs ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent TEXT NOT NULL,
  role_context TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  input_ref JSONB,
  output_ref JSONB,
  error TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_created_at ON public.agent_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_intent ON public.agent_runs(intent);

ALTER TABLE public.agent_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read all agent_runs"
  ON public.agent_runs FOR SELECT
  TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users read own agent_runs"
  ON public.agent_runs FOR SELECT
  TO authenticated USING (created_by = auth.uid());

CREATE POLICY "Authenticated can insert agent_runs"
  ON public.agent_runs FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update agent_runs"
  ON public.agent_runs FOR UPDATE
  TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- 3. Audit log extensions (additive, defaults preserve existing behavior)
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_type TEXT NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS agent_run_id UUID REFERENCES public.agent_runs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_type ON public.audit_logs(actor_type);

-- 4. Knowledge Engine (isolated; never joined to patient data) ----
CREATE TABLE IF NOT EXISTS public.kb_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL DEFAULT 'upload',
  title TEXT,
  file_url TEXT,
  mime_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  summary TEXT,
  uploaded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.kb_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID NOT NULL REFERENCES public.kb_documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  page INTEGER,
  embedding JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc ON public.kb_chunks(doc_id);

CREATE TABLE IF NOT EXISTS public.kb_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID NOT NULL REFERENCES public.kb_documents(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  confidence NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_tags_doc ON public.kb_tags(doc_id);

ALTER TABLE public.kb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_tags ENABLE ROW LEVEL SECURITY;

-- Read: any authenticated user. Write: admin or owner (uploader).
CREATE POLICY "Authenticated read kb_documents"
  ON public.kb_documents FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin or owner insert kb_documents"
  ON public.kb_documents FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admin or owner update kb_documents"
  ON public.kb_documents FOR UPDATE TO authenticated
  USING (uploaded_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete kb_documents"
  ON public.kb_documents FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Authenticated read kb_chunks"
  ON public.kb_chunks FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage kb_chunks"
  ON public.kb_chunks FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Authenticated read kb_tags"
  ON public.kb_tags FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage kb_tags"
  ON public.kb_tags FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
