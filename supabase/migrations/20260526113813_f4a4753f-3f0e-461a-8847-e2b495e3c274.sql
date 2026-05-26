-- Seed default feature-flag rows so admins have toggles to flip in Settings → Feature flags.
INSERT INTO public.app_feature_flags (name, enabled, description) VALUES
  ('command_center', true,  'Enables the legacy Fluidic Command Center page at /command/classic.'),
  ('command_hub',    true,  'Enables the conversational Command Hub (default landing for admins).'),
  ('knowledge_engine', true, 'Enables the Knowledge Engine ingest UI at /agent/ingest.')
ON CONFLICT (name) DO NOTHING;