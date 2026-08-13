-- ============ 0. audit scaffold (read back, then dropped next turn) ============
DROP TABLE IF EXISTS public._step3_audit;
CREATE TABLE public._step3_audit (
  phase text, kind text, user_id uuid, module text, action text, resource text,
  granted boolean, note text
);

INSERT INTO public._step3_audit (phase, kind, user_id, module, action, resource, granted)
SELECT 'before', 'matrix', pr.user_id, p.module, p.action, coalesce(p.resource,''),
       public.has_permission(pr.user_id, p.module, p.action, p.resource)
FROM (SELECT DISTINCT user_id FROM public.profiles WHERE user_id IS NOT NULL) pr
CROSS JOIN public.permissions p;

INSERT INTO public._step3_audit (phase, kind, note)
SELECT 'before', 'can_access_patient_md5', md5(pg_get_functiondef(p.oid))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname='public' AND p.proname='can_access_patient';

INSERT INTO public._step3_audit (phase, kind, note)
SELECT 'before', 'access_snapshot',
       md5(string_agg(user_id::text||patient_id::text||granted::text, '|' ORDER BY user_id, patient_id))
       ||' rows='||count(*)||' granted='||count(*) FILTER (WHERE granted)
FROM (
  SELECT pr.user_id, pt.id AS patient_id, public.can_access_patient(pr.user_id, pt.id) AS granted
  FROM (SELECT DISTINCT user_id FROM public.profiles WHERE user_id IS NOT NULL) pr
  CROSS JOIN public.patients pt
) s;

-- ============ 1. platform-only ceiling helper ============
CREATE OR REPLACE FUNCTION public.is_platform_only_permission(_module text, _action text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT _module IN (
           'clinical',            -- D6: org authority is never clinical access
           'audit',               -- share-audit review is platform-only
           'platform','organisations','permissions','roles',
           'email','domains','cron','feature_flags','impersonation','share_audit'
         )
      OR _action IN ('purge','hard_delete','impersonate','grant_platform_admin','administer')
$$;

REVOKE ALL ON FUNCTION public.is_platform_only_permission(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_only_permission(text, text) TO authenticated, service_role;

-- ============ 2. org-aware 5-arg has_permission ============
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

  SELECT role INTO _user_role FROM public.user_roles WHERE user_id = _user LIMIT 1;
  IF _user_role IS NULL THEN _user_role := 'user'; END IF;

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

REVOKE ALL ON FUNCTION public.has_permission(uuid, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text, text, text, uuid) TO authenticated, service_role;

-- ============ 3. legacy signatures delegate with _org = NULL ============
CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text, _resource text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_permission(_user, _module, _action, _resource, NULL::uuid)
$$;

CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_permission(_user, _module, _action, NULL::text, NULL::uuid)
$$;

-- ============ 4. after snapshots ============
INSERT INTO public._step3_audit (phase, kind, user_id, module, action, resource, granted)
SELECT 'after', 'matrix', pr.user_id, p.module, p.action, coalesce(p.resource,''),
       public.has_permission(pr.user_id, p.module, p.action, p.resource)
FROM (SELECT DISTINCT user_id FROM public.profiles WHERE user_id IS NOT NULL) pr
CROSS JOIN public.permissions p;

INSERT INTO public._step3_audit (phase, kind, note)
SELECT 'after', 'can_access_patient_md5', md5(pg_get_functiondef(p.oid))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname='public' AND p.proname='can_access_patient';

INSERT INTO public._step3_audit (phase, kind, note)
SELECT 'after', 'access_snapshot',
       md5(string_agg(user_id::text||patient_id::text||granted::text, '|' ORDER BY user_id, patient_id))
       ||' rows='||count(*)||' granted='||count(*) FILTER (WHERE granted)
FROM (
  SELECT pr.user_id, pt.id AS patient_id, public.can_access_patient(pr.user_id, pt.id) AS granted
  FROM (SELECT DISTINCT user_id FROM public.profiles WHERE user_id IS NOT NULL) pr
  CROSS JOIN public.patients pt
) s;

-- ============ 5. ceiling test inside a rolled-back subtransaction ============
DO $do$
DECLARE
  _u uuid; _e uuid; _pid uuid; _res boolean; _res2 boolean;
BEGIN
  SELECT user_id INTO _u FROM public.profiles p
   WHERE NOT public.has_role(p.user_id, 'admin') LIMIT 1;
  SELECT id INTO _e FROM public.settings_entities LIMIT 1;
  SELECT id INTO _pid FROM public.permissions WHERE module='clinical' AND action='view' LIMIT 1;

  BEGIN
    INSERT INTO public.role_permissions(role, permission_id, scope) VALUES ('viewer', _pid, 'org');
    INSERT INTO public.entity_users(entity_id, user_id, role) VALUES (_e, _u, 'viewer');
    _res  := public.has_permission(_u, 'clinical', 'view', NULL::text, _e);   -- must be false (ceiling)
    _res2 := public.has_permission(_u, 'crm', 'view', NULL::text, NULL::uuid); -- must equal global-only result
    RAISE EXCEPTION 'rollback_probe:%|%', _res, _res2;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'rollback_probe:%' THEN
      INSERT INTO public._step3_audit(phase, kind, note)
      VALUES ('test', 'ceiling_probe_rolled_back', SQLERRM);
    ELSE
      RAISE;
    END IF;
  END;
END
$do$;

GRANT SELECT ON public._step3_audit TO service_role;