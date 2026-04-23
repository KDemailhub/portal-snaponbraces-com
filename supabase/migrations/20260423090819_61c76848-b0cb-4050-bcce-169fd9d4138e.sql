-- Batch 3: Sub-module (resource-level) permissions
-- Adds optional `resource` column to permissions, role_permissions, and user_permission_overrides.
-- NULL resource = module-wide rule (existing behavior).
-- Resource-specific deny wins; otherwise resource-specific grant; otherwise module-wide rule.

ALTER TABLE public.permissions
  ADD COLUMN IF NOT EXISTS resource text;

ALTER TABLE public.role_permissions
  ADD COLUMN IF NOT EXISTS resource text;

ALTER TABLE public.user_permission_overrides
  ADD COLUMN IF NOT EXISTS resource text;

-- Drop existing unique constraints if present and recreate including resource
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'permissions_module_action_key') THEN
    ALTER TABLE public.permissions DROP CONSTRAINT permissions_module_action_key;
  END IF;
END$$;

CREATE UNIQUE INDEX IF NOT EXISTS permissions_module_action_resource_uidx
  ON public.permissions (module, action, COALESCE(resource, ''));

-- has_permission overload that supports an optional resource
CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text, _resource text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _module_perm_id uuid;
  _resource_perm_id uuid;
  _user_role text;
  _override boolean;
BEGIN
  IF _user IS NULL THEN RETURN false; END IF;

  -- Admin always wins
  IF public.has_role(_user, 'admin') THEN RETURN true; END IF;

  -- Resolve module-wide perm row (resource IS NULL)
  SELECT id INTO _module_perm_id FROM public.permissions
   WHERE module = _module AND action = _action AND resource IS NULL
   LIMIT 1;

  -- Resolve resource-specific perm row, if requested
  IF _resource IS NOT NULL THEN
    SELECT id INTO _resource_perm_id FROM public.permissions
     WHERE module = _module AND action = _action AND resource = _resource
     LIMIT 1;
  END IF;

  SELECT role INTO _user_role FROM public.user_roles WHERE user_id = _user LIMIT 1;
  IF _user_role IS NULL THEN _user_role := 'user'; END IF;

  -- 1. Resource-specific override (deny wins)
  IF _resource_perm_id IS NOT NULL THEN
    SELECT granted INTO _override
      FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _resource_perm_id;
    IF _override IS NOT NULL THEN
      RETURN _override;
    END IF;

    -- 2. Resource-specific role grant
    IF EXISTS (
      SELECT 1 FROM public.role_permissions
      WHERE role = _user_role AND permission_id = _resource_perm_id
    ) THEN
      -- still allow module-wide deny override to win below
      NULL;
    END IF;
  END IF;

  -- 3. Module-wide override
  IF _module_perm_id IS NOT NULL THEN
    SELECT granted INTO _override
      FROM public.user_permission_overrides
     WHERE user_id = _user AND permission_id = _module_perm_id;
    IF _override IS NOT NULL THEN
      RETURN _override;
    END IF;
  END IF;

  -- 4. Resource-specific role grant (positive)
  IF _resource_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _resource_perm_id
  ) THEN
    RETURN true;
  END IF;

  -- 5. Module-wide role grant
  IF _module_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _module_perm_id
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$function$;

-- Keep the 3-arg signature working: delegate to the new 4-arg version with NULL resource
CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.has_permission(_user, _module, _action, NULL::text)
$function$;