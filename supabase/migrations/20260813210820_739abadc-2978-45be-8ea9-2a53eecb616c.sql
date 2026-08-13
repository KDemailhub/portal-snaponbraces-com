DO $$ BEGIN PERFORM public.access_parity_take('pre_step4'); END $$;

CREATE TABLE public.org_modules (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  module text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, module)
);

GRANT SELECT ON public.org_modules TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.org_modules TO authenticated;
GRANT ALL ON public.org_modules TO service_role;

ALTER TABLE public.org_modules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_modules_read_authenticated" ON public.org_modules
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "org_modules_admin_manage" ON public.org_modules
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_org_modules_updated_at
  BEFORE UPDATE ON public.org_modules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Seed: every existing organisation gets every known module ENABLED, so the
-- resolver is a no-op for current users.
INSERT INTO public.org_modules (org_id, module, enabled)
SELECT o.id, m.module, true
FROM public.organisations o
CROSS JOIN (SELECT DISTINCT module FROM public.permissions) m
ON CONFLICT (org_id, module) DO NOTHING;

-- Single source of truth for module enablement. Absence of a row means
-- ENABLED (a newly introduced module must never silently vanish), and
-- 'settings' is never gateable so an admin can always re-enable modules.
CREATE OR REPLACE FUNCTION public.org_module_enabled(_org uuid, _module text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _target uuid;
  _enabled boolean;
BEGIN
  IF _module IS NULL THEN RETURN true; END IF;
  IF _module = 'settings' THEN RETURN true; END IF;

  _target := COALESCE(_org, (SELECT id FROM public.organisations WHERE is_default LIMIT 1));
  IF _target IS NULL THEN RETURN true; END IF;

  SELECT enabled INTO _enabled
    FROM public.org_modules
   WHERE org_id = _target AND module = _module
   LIMIT 1;

  IF _enabled IS NULL THEN RETURN true; END IF;
  RETURN _enabled;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.org_module_enabled(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text, _resource text, _org uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _module_perm_id uuid;
  _resource_perm_id uuid;
  _user_role text;
  _org_role text;
  _override boolean;
BEGIN
  IF _user IS NULL THEN RETURN false; END IF;

  -- 0. Tenant module enablement. A disabled module denies BEFORE any grant,
  --    role or admin short-circuit is consulted.
  IF NOT public.org_module_enabled(_org, _module) THEN RETURN false; END IF;

  -- Platform admin always wins
  IF public.has_role(_user, 'admin') THEN RETURN true; END IF;

  SELECT id INTO _module_perm_id FROM public.permissions
   WHERE module = _module AND action = _action AND resource IS NULL
   LIMIT 1;

  IF _resource IS NOT NULL THEN
    SELECT id INTO _resource_perm_id FROM public.permissions
     WHERE module = _module AND action = _action AND resource = _resource
     LIMIT 1;
  END IF;

  -- No implicit fallback role: a person with no user_roles row resolves to
  -- NULL and therefore matches no role grant (fail closed). Explicit
  -- per-user overrides below still apply.
  SELECT role INTO _user_role FROM public.user_roles WHERE user_id = _user LIMIT 1;

  -- 1. Resource-specific explicit override (deny wins over every grant)
  IF _resource_perm_id IS NOT NULL THEN
    SELECT granted INTO _override
      FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _resource_perm_id;
    IF _override IS NOT NULL THEN
      RETURN _override;
    END IF;
  END IF;

  -- 2. Module-wide explicit override
  IF _module_perm_id IS NOT NULL THEN
    SELECT granted INTO _override
      FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _module_perm_id;
    IF _override IS NOT NULL THEN
      RETURN _override;
    END IF;
  END IF;

  IF _user_role IS NULL THEN RETURN false; END IF;

  -- 3. Resource-specific GLOBAL role grant
  IF _resource_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _resource_perm_id AND scope = 'global'
  ) THEN
    RETURN true;
  END IF;

  -- 4. Module-wide GLOBAL role grant
  IF _module_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _module_perm_id AND scope = 'global'
  ) THEN
    RETURN true;
  END IF;

  -- 5. Org-scoped escalation. Only when an organisation is supplied; omitting
  --    _org therefore yields global rights only (fail closed).
  IF _org IS NOT NULL AND NOT public.is_platform_only_permission(_module, _action) THEN
    SELECT eu.role INTO _org_role
      FROM public.entity_users eu
     WHERE eu.user_id = _user AND eu.entity_id = _org AND eu.role IS NOT NULL
     LIMIT 1;

    IF _org_role IS NOT NULL THEN
      IF _resource_perm_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.role_permissions
        WHERE role = _org_role AND permission_id = _resource_perm_id AND scope = 'org'
      ) THEN
        RETURN true;
      END IF;

      IF _module_perm_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.role_permissions
        WHERE role = _org_role AND permission_id = _module_perm_id AND scope = 'org'
      ) THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$function$;

DO $$ BEGIN PERFORM public.access_parity_take('post_step4'); END $$;