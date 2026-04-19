-- =========================================================
-- Bimodal Agentic — M2/M3 runtime substrate
-- =========================================================

-- 1. Agent alerts table (proactive notifications from autonomous loop)
CREATE TABLE IF NOT EXISTS public.agent_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_type text NOT NULL,
  severity text NOT NULL DEFAULT 'info', -- info | warning | critical
  summary text NOT NULL,
  ref_table text,
  ref_id text,
  role_scope text, -- which role this alert is most relevant for
  status text NOT NULL DEFAULT 'open',  -- open | acknowledged | resolved
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  agent_run_id uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_alerts_status_idx ON public.agent_alerts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_alerts_role_idx ON public.agent_alerts(role_scope, status);

ALTER TABLE public.agent_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage agent_alerts"
  ON public.agent_alerts FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Authenticated can insert agent_alerts"
  ON public.agent_alerts FOR INSERT TO authenticated
  WITH CHECK (true); -- service-role/edge functions write; user inserts also allowed for manual flags

CREATE POLICY "Staff read scoped agent_alerts"
  ON public.agent_alerts FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR role_scope IS NULL
    OR public.has_role(auth.uid(), role_scope)
  );

CREATE POLICY "Staff acknowledge scoped agent_alerts"
  ON public.agent_alerts FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR (role_scope IS NOT NULL AND public.has_role(auth.uid(), role_scope))
  );

-- 2. Storage bucket for Knowledge Engine uploads (private)
INSERT INTO storage.buckets (id, name, public)
VALUES ('kb-assets', 'kb-assets', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Admins manage kb-assets storage"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'kb-assets' AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id = 'kb-assets' AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users upload to own kb-assets folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'kb-assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Users read own kb-assets"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'kb-assets'
    AND (auth.uid()::text = (storage.foldername(name))[1] OR public.has_role(auth.uid(), 'admin'))
  );

-- 3. Cron extensions for autonomous loop
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 4. Seed feature flags (idempotent)
INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES
  ('agentic_v1', true,  'Master switch for Bimodal Agentic foundation (audit + agent_runs + conflict resolver).'),
  ('knowledge_engine', false, 'Enables Knowledge Engine ingestion + query (M2).'),
  ('command_center', false, 'Enables Fluidic Command Center + autonomous loop UI (M3).')
ON CONFLICT (name) DO NOTHING;