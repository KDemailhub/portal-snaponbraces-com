-- Layer 4: custom roles become real and assignable.
--
-- A person keeps their BASE role in public.user_roles (row-level security across
-- the database is written against those base role names, so it must not change).
-- On top of that they may hold ONE custom role. When a custom role is assigned,
-- the permission grid grants of that custom role are used in place of the base
-- role's grants; database row-level security still caps data access at the base
-- role. Per-user overrides keep winning over both, exactly as before.

CREATE TABLE IF NOT EXISTS public.user_custom_roles (
  user_id uuid PRIMARY KEY,
  role_key text NOT NULL REFERENCES public.custom_roles(key) ON UPDATE CASCADE ON DELETE CASCADE,
  assigned_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_custom_roles TO authenticated;
GRANT ALL ON public.user_custom_roles TO service_role;

ALTER TABLE public.user_custom_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage user custom roles"
  ON public.user_custom_roles FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users read own custom role"
  ON public.user_custom_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_user_custom_roles_role_key ON public.user_custom_roles(role_key);

-- has_permission: identical to the previous definition except that the role used
-- for role_permissions lookups is the assigned custom role when one exists.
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
  _grid_role text;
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

  -- An assigned custom role replaces the base role for grid lookups.
  SELECT ucr.role_key INTO _grid_role
    FROM public.user_custom_roles ucr
    WHERE ucr.user_id = _user
    LIMIT 1;
  IF _grid_role IS NULL THEN _grid_role := _user_role; END IF;

  IF _resource_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _grid_role AND permission_id = _resource_perm_id AND scope = 'global'
  ) THEN RETURN true; END IF;

  IF _module_perm_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _grid_role AND permission_id = _module_perm_id AND scope = 'global'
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
$function$;