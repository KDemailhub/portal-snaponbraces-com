INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES ('command_hub', true, 'Fluidic Command Hub: intent bar, dynamic chips, generative widget projection')
ON CONFLICT (name) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now();