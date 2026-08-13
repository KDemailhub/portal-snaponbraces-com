CREATE TABLE IF NOT EXISTS public._step3_audit2 (note text);

DO $do$
DECLARE
  _u uuid; _e uuid;
  _p_clin uuid; _p_admin uuid; _p_audit uuid;
  r record;
  _out text := '';
BEGIN
  -- pick a non-admin user with NO global clinical/audit/settings-administer rights
  SELECT p.user_id INTO _u
    FROM public.profiles p
   WHERE p.user_id IS NOT NULL
     AND NOT public.has_role(p.user_id, 'admin')
     AND NOT public.has_permission(p.user_id, 'clinical', 'view')
     AND NOT public.has_permission(p.user_id, 'audit', 'view')
     AND NOT public.has_permission(p.user_id, 'settings', 'administer')
   LIMIT 1;
  SELECT id INTO _e FROM public.settings_entities LIMIT 1;
  SELECT id INTO _p_clin  FROM public.permissions WHERE module='clinical' AND action='view' LIMIT 1;
  SELECT id INTO _p_admin FROM public.permissions WHERE module='settings' AND action='administer' LIMIT 1;
  SELECT id INTO _p_audit FROM public.permissions WHERE module='audit' AND action='export' LIMIT 1;

  _out := 'probe_user='||coalesce(_u::text,'NONE')||' org='||coalesce(_e::text,'NONE');

  BEGIN
    -- deliberately bad scope='org' grants for platform-only actions
    INSERT INTO public.role_permissions(role, permission_id, scope) VALUES
      ('viewer', _p_clin, 'org'), ('viewer', _p_admin, 'org'), ('viewer', _p_audit, 'org');
    -- also a legitimate org grant, to prove the org branch itself works
    INSERT INTO public.entity_users(entity_id, user_id, role) VALUES (_e, _u, 'viewer');

    _out := _out
      ||' | clinical.view  with_org='||public.has_permission(_u,'clinical','view',NULL::text,_e)
      ||' no_org='||public.has_permission(_u,'clinical','view',NULL::text,NULL::uuid)
      ||' | settings.administer with_org='||public.has_permission(_u,'settings','administer',NULL::text,_e)
      ||' | audit.export with_org='||public.has_permission(_u,'audit','export',NULL::text,_e)
      ||' | crm.view (legit org grant) with_org='||public.has_permission(_u,'crm','view',NULL::text,_e)
      ||' no_org='||public.has_permission(_u,'crm','view',NULL::text,NULL::uuid)
      ||' | other_org='||public.has_permission(_u,'crm','view',NULL::text,gen_random_uuid());

    RAISE EXCEPTION 'probe:%', _out;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'probe:%' THEN
      INSERT INTO public._step3_audit2(note) VALUES (SQLERRM);
    ELSE RAISE; END IF;
  END;
END
$do$;

GRANT SELECT ON public._step3_audit2 TO service_role;