SELECT public.access_parity_take('pre_step4a');

DROP TABLE IF EXISTS public.step4_gate_probe;

ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'clinic';
ALTER TABLE public.organisations
  DROP CONSTRAINT IF EXISTS organisations_kind_check;
ALTER TABLE public.organisations
  ADD CONSTRAINT organisations_kind_check
  CHECK (kind IN ('platform','clinic','lab','company'));

-- The pre-existing tenant is the platform tenant: every module stays enabled.
UPDATE public.organisations SET kind = 'platform' WHERE is_default;

-- Which organisations does this person actually belong to?
CREATE OR REPLACE FUNCTION public.user_org_ids(_user uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(DISTINCT o), '{}'::uuid[])
  FROM (
    SELECT eu.entity_id AS o
      FROM public.entity_users eu
      JOIN public.organisations org ON org.id = eu.entity_id
     WHERE eu.user_id = _user
    UNION
    SELECT se.org_id AS o
      FROM public.entity_users eu
      JOIN public.settings_entities se ON se.id = eu.entity_id
     WHERE eu.user_id = _user AND se.org_id IS NOT NULL
  ) s
  WHERE o IS NOT NULL
$$;

-- Resolver. No default-organisation fallback: an omitted _org resolves through
-- the caller's OWN membership, never through another tenant's configuration.
CREATE OR REPLACE FUNCTION public.org_module_enabled(_org uuid, _module text, _user uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _who uuid := COALESCE(_user, auth.uid());
  _orgs uuid[];
  _enabled boolean;
BEGIN
  IF _module IS NULL THEN RETURN true; END IF;
  IF _module = 'settings' THEN RETURN true; END IF;

  IF _org IS NOT NULL THEN
    SELECT enabled INTO _enabled
      FROM public.org_modules
     WHERE org_id = _org AND module = _module
     LIMIT 1;
    RETURN COALESCE(_enabled, true);
  END IF;

  IF _who IS NULL THEN RETURN true; END IF;

  _orgs := public.user_org_ids(_who);
  -- No resolvable organisation: leave ungated. Such a caller holds global
  -- grants only (org escalation requires an explicit _org) and RLS still
  -- restricts every row. Denying here would also precede the admin
  -- short-circuit and lock out platform admins.
  IF _orgs IS NULL OR array_length(_orgs, 1) IS NULL THEN RETURN true; END IF;

  SELECT bool_or(COALESCE(m.enabled, true)) INTO _enabled
    FROM unnest(_orgs) AS t(org_id)
    LEFT JOIN public.org_modules m
           ON m.org_id = t.org_id AND m.module = _module;

  RETURN COALESCE(_enabled, true);
END;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text, _resource text, _org uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
  IF NOT public.org_module_enabled(_org, _module, _user) THEN RETURN false; END IF;

  IF public.has_role(_user, 'admin') THEN RETURN true; END IF;

  SELECT id INTO _module_perm_id FROM public.permissions
   WHERE module = _module AND action = _action AND resource IS NULL
   LIMIT 1;

  IF _resource IS NOT NULL THEN
    SELECT id INTO _resource_perm_id FROM public.permissions
     WHERE module = _module AND action = _action AND resource = _resource
     LIMIT 1;
  END IF;

  SELECT role INTO _user_role FROM public.user_roles WHERE user_id = _user LIMIT 1;

  IF _resource_perm_id IS NOT NULL THEN
    SELECT granted INTO _override FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _resource_perm_id;
    IF _override IS NOT NULL THEN RETURN _override; END IF;
  END IF;

  IF _module_perm_id IS NOT NULL THEN
    SELECT granted INTO _override FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _module_perm_id;
    IF _override IS NOT NULL THEN RETURN _override; END IF;
  END IF;

  IF _user_role IS NULL THEN RETURN false; END IF;

  IF _resource_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _resource_perm_id AND scope = 'global'
  ) THEN RETURN true; END IF;

  IF _module_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _module_perm_id AND scope = 'global'
  ) THEN RETURN true; END IF;

  IF _org IS NOT NULL AND NOT public.is_platform_only_permission(_module, _action) THEN
    SELECT eu.role INTO _org_role FROM public.entity_users eu
     WHERE eu.user_id = _user AND eu.entity_id = _org AND eu.role IS NOT NULL
     LIMIT 1;

    IF _org_role IS NOT NULL THEN
      IF _resource_perm_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.role_permissions
        WHERE role = _org_role AND permission_id = _resource_perm_id AND scope = 'org'
      ) THEN RETURN true; END IF;

      IF _module_perm_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.role_permissions
        WHERE role = _org_role AND permission_id = _module_perm_id AND scope = 'org'
      ) THEN RETURN true; END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

-- Conservative starting set per tenant kind. Explicit rows, never inheritance.
CREATE OR REPLACE FUNCTION public.org_default_modules(_kind text)
RETURNS TABLE(module text, enabled boolean)
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  WITH all_modules(m) AS (
    SELECT unnest(ARRAY[
      'analytics','appointments','assets','audit','clinical','communications',
      'critical_transitions','crm','design','dispatch','finance','inventory',
      'invoicing','kanban','kiosk','knowledge','presets','production',
      'settings','terminology','tools','vendor'
    ])
  ), on_set(m) AS (
    SELECT unnest(
      CASE _kind
        WHEN 'clinic' THEN ARRAY['settings','clinical','appointments','communications','assets','presets','invoicing','tools','terminology','kanban']
        WHEN 'lab' THEN ARRAY['settings','production','design','dispatch','inventory','vendor','kanban','communications','assets','presets','invoicing','tools','terminology']
        ELSE (SELECT array_agg(m) FROM all_modules)
      END
    )
  )
  SELECT a.m, EXISTS (SELECT 1 FROM on_set o WHERE o.m = a.m) FROM all_modules a
$$;

CREATE OR REPLACE FUNCTION public.seed_org_modules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.org_modules (org_id, module, enabled)
  SELECT NEW.id, d.module, d.enabled FROM public.org_default_modules(NEW.kind) d
  ON CONFLICT (org_id, module) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_org_modules ON public.organisations;
CREATE TRIGGER trg_seed_org_modules
AFTER INSERT ON public.organisations
FOR EACH ROW EXECUTE FUNCTION public.seed_org_modules();

SELECT public.access_parity_take('post_step4a');