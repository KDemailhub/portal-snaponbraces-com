TRUNCATE public._step3_audit2;

DO $do$
DECLARE
  _u uuid := gen_random_uuid();   -- synthetic user: no global role, no overrides
  _e uuid;
  _p_clin uuid; _p_admin uuid; _p_audit uuid;
  _out text := '';
BEGIN
  SELECT id INTO _e FROM public.settings_entities LIMIT 1;
  SELECT id INTO _p_clin  FROM public.permissions WHERE module='clinical' AND action='view' LIMIT 1;
  SELECT id INTO _p_admin FROM public.permissions WHERE module='settings' AND action='administer' LIMIT 1;
  SELECT id INTO _p_audit FROM public.permissions WHERE module='audit' AND action='export' LIMIT 1;

  BEGIN
    INSERT INTO public.role_permissions(role, permission_id, scope) VALUES
      ('viewer', _p_clin, 'org'), ('viewer', _p_admin, 'org'), ('viewer', _p_audit, 'org');
    INSERT INTO public.entity_users(entity_id, user_id, role) VALUES (_e, _u, 'viewer');

    _out :=
       'BAD clinical.view org='||public.has_permission(_u,'clinical','view',NULL::text,_e)
      ||' | BAD settings.administer org='||public.has_permission(_u,'settings','administer',NULL::text,_e)
      ||' | BAD audit.export org='||public.has_permission(_u,'audit','export',NULL::text,_e)
      ||' | LEGIT crm.view org='||public.has_permission(_u,'crm','view',NULL::text,_e)
      ||' | crm.view no_org='||public.has_permission(_u,'crm','view',NULL::text,NULL::uuid)
      ||' | crm.view wrong_org='||public.has_permission(_u,'crm','view',NULL::text,gen_random_uuid())
      ||' | LEGIT finance.view(viewer has none) org='||public.has_permission(_u,'finance','view',NULL::text,_e)
      ||' | 4arg legacy crm.view='||public.has_permission(_u,'crm','view',NULL::text)
      ||' | 3arg legacy crm.view='||public.has_permission(_u,'crm','view');

    RAISE EXCEPTION 'probe:%', _out;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'probe:%' THEN
      INSERT INTO public._step3_audit2(note) VALUES (SQLERRM);
    ELSE RAISE; END IF;
  END;
END
$do$;