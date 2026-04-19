INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES
  ('agentic_v1', true, 'Foundation services + conflict middleware + audit extensions'),
  ('command_center', true, 'Fluidic Command Center page (/command) with role-projected widgets'),
  ('knowledge_engine', true, 'Knowledge Engine ingestion (/agent/ingest) and grounded Brain query')
ON CONFLICT (name) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now();