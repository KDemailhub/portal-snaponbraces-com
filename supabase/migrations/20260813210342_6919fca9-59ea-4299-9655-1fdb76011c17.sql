DO $$ BEGIN PERFORM public.access_parity_take('pre_step3a'); END $$;

DELETE FROM public.role_permissions rp
USING public.permissions p
WHERE p.id = rp.permission_id
  AND rp.role = 'user'
  AND rp.scope = 'global'
  AND ((p.module = 'clinical' AND p.action = 'view') OR (p.module = 'invoicing' AND p.action = 'view'));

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

CREATE OR REPLACE FUNCTION public.get_asset_access_policy(_user_id uuid)
 RETURNS TABLE(view_own boolean, view_others boolean, download_own boolean, download_others boolean, force_watermark_on_download boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
BEGIN
  -- Per-user override
  RETURN QUERY
  SELECT p.view_own, p.view_others, p.download_own, p.download_others, p.force_watermark_on_download
  FROM public.asset_access_policies p
  WHERE p.scope = 'user' AND p.scope_id = _user_id::text
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- Role default
  SELECT ur.role::text INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = _user_id
  ORDER BY CASE ur.role::text WHEN 'admin' THEN 0 ELSE 1 END
  LIMIT 1;

  -- No implicit 'user' fallback: an account with no role falls through to the
  -- conservative policy below (own assets visible, no downloads).
  IF v_role IS NOT NULL THEN
    RETURN QUERY
    SELECT p.view_own, p.view_others, p.download_own, p.download_others, p.force_watermark_on_download
    FROM public.asset_access_policies p
    WHERE p.scope = 'role' AND p.scope_id = v_role
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;
  END IF;

  -- Conservative fallback
  RETURN QUERY SELECT true, false, false, false, true;
END;
$function$;

DO $$ BEGIN PERFORM public.access_parity_take('post_step3a'); END $$;