-- Ensure a global branding_settings row exists so admin Save (upsert) and
-- WatermarkedImage loads always have a target row. Without this, the prior
-- UPDATE .eq('scope','global') in BrandingCard silently affected 0 rows and
-- the configured watermark text never persisted.
INSERT INTO public.branding_settings (scope)
VALUES ('global')
ON CONFLICT (scope) DO NOTHING;
