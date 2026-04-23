-- Seed signups_enabled flag (ON per user choice; admin can flip later)
INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES ('signups_enabled', true, 'Allow public sign up at /auth. When OFF, only admins can create users via the create-user edge function.')
ON CONFLICT (name) DO NOTHING;

-- Server-side belt-and-braces: when signups_enabled = false, an INSERT into auth.users
-- is allowed ONLY if the email already exists in public.profiles (i.e. created by admin
-- via the create-user edge function which runs as service_role and bypasses this trigger).
CREATE OR REPLACE FUNCTION public.enforce_signup_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _enabled boolean;
BEGIN
  SELECT enabled INTO _enabled FROM public.app_feature_flags WHERE name = 'signups_enabled';
  IF _enabled IS NULL OR _enabled = true THEN
    RETURN NEW;
  END IF;
  -- Gate is OFF: only allow the insert if the email is pre-registered in profiles
  IF NEW.email IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE lower(email) = lower(NEW.email)
  ) THEN
    RAISE EXCEPTION 'Sign-up is disabled. Contact your administrator to be invited.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_signup_gate_trigger ON auth.users;
CREATE TRIGGER enforce_signup_gate_trigger
BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.enforce_signup_gate();

-- Admin handbook helper: live RBAC matrix snapshot (used by edge function PDF builder)
CREATE OR REPLACE FUNCTION public.admin_handbook_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _result jsonb;
BEGIN
  -- Only admins may read the handbook snapshot
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden: admin role required';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'roles', COALESCE((
      SELECT jsonb_agg(DISTINCT role) FROM public.user_roles
    ), '[]'::jsonb),
    'permissions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'module', module, 'action', action, 'resource', resource, 'description', description
      ) ORDER BY module, action) FROM public.permissions
    ), '[]'::jsonb),
    'role_permissions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'role', rp.role,
        'module', p.module,
        'action', p.action,
        'resource', p.resource
      )) FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
    ), '[]'::jsonb),
    'feature_flags', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'name', name, 'enabled', enabled, 'description', description
      ) ORDER BY name) FROM public.app_feature_flags
    ), '[]'::jsonb),
    'notification_templates', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'event_type', event_type,
        'title_template', title_template,
        'is_email_enabled', is_email_enabled
      ) ORDER BY event_type) FROM public.notification_templates
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'users', (SELECT count(*) FROM public.profiles),
      'patients', (SELECT count(*) FROM public.patients WHERE archived_at IS NULL),
      'invoices', (SELECT count(*) FROM public.invoices WHERE coalesce(is_deleted,false) = false),
      'production_jobs', (SELECT count(*) FROM public.production_jobs WHERE coalesce(is_deleted,false) = false),
      'aligner_treatments', (SELECT count(*) FROM public.aligner_treatments WHERE status <> 'superseded')
    )
  ) INTO _result;
  RETURN _result;
END;
$$;