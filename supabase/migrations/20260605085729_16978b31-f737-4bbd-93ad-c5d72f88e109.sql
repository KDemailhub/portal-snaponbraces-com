
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS country text;
ALTER TABLE public.settings_entities ADD COLUMN IF NOT EXISTS timezone text;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name, email, timezone, country)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email),
    NEW.email,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'timezone', ''), 'Asia/Kolkata'),
    NULLIF(NEW.raw_user_meta_data->>'country', '')
  );
  RETURN NEW;
END;
$$;

-- Resolve the effective IANA tz for a project (patient).
-- Fallback chain: primary owner profile.tz -> user_id profile.tz -> 'Asia/Kolkata'.
CREATE OR REPLACE FUNCTION public.get_effective_tz(_patient_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.timezone
       FROM public.patients pa
       JOIN public.profiles p
         ON p.user_id = COALESCE(pa.primary_user_id, pa.user_id)
      WHERE pa.id = _patient_id
      LIMIT 1),
    'Asia/Kolkata'
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_effective_tz(uuid) TO authenticated, anon;

INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES
  ('admin_mfa_required', false, 'When enabled, admin role users must enroll TOTP MFA before accessing the app.'),
  ('legacy_dummy_cleanup_enabled', true, 'Enables /admin/data-quality cleanup tool for legacy @dummy.local accounts.'),
  ('asset_dedup_backfill_enabled', true, 'Enables /admin/data-quality dedup backfill tool for legacy duplicate assets.')
ON CONFLICT (name) DO NOTHING;
