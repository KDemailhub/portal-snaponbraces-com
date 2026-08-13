TRUNCATE public._step3_audit2;

DO $do$
DECLARE
  _u uuid := gen_random_uuid(); _e uuid; _out text;
  _p1 uuid; _p2 uuid; _p3 uuid; _p4 uuid;
BEGIN
  SELECT id INTO _e FROM public.settings_entities LIMIT 1;
  SELECT id INTO _p1 FROM public.permissions WHERE module='clinical' AND action='edit';
  SELECT id INTO _p2 FROM public.permissions WHERE module='clinical' AND action='delete';
  SELECT id INTO _p3 FROM public.permissions WHERE module='audit' AND action='view';
  SELECT id INTO _p4 FROM public.permissions WHERE module='settings' AND action='administer';

  BEGIN
    INSERT INTO public.role_permissions(role, permission_id, scope) VALUES
      ('viewer', _p1, 'org'), ('viewer', _p2, 'org'), ('viewer', _p3, 'org'), ('viewer', _p4, 'org');
    INSERT INTO public.entity_users(entity_id, user_id, role) VALUES (_e, _u, 'viewer');

    _out :=
       'baseline(no org grant needed) clinical.edit no_org='||public.has_permission(_u,'clinical','edit',NULL::text,NULL::uuid)
      ||' | BAD clinical.edit WITH org='||public.has_permission(_u,'clinical','edit',NULL::text,_e)
      ||' | BAD clinical.delete WITH org='||public.has_permission(_u,'clinical','delete',NULL::text,_e)
      ||' | BAD audit.view WITH org='||public.has_permission(_u,'audit','view',NULL::text,_e)
      ||' | BAD settings.administer WITH org='||public.has_permission(_u,'settings','administer',NULL::text,_e)
      ||' | LEGIT crm.view WITH org='||public.has_permission(_u,'crm','view',NULL::text,_e)
      ||' | crm.view no_org='||public.has_permission(_u,'crm','view',NULL::text,NULL::uuid)
      ||' | crm.view wrong_org='||public.has_permission(_u,'crm','view',NULL::text,gen_random_uuid())
      ||' | finance.view WITH org (viewer ungranted)='||public.has_permission(_u,'finance','view',NULL::text,_e);
    RAISE EXCEPTION 'probe:%', _out;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'probe:%' THEN INSERT INTO public._step3_audit2(note) VALUES (SQLERRM);
    ELSE RAISE; END IF;
  END;
END
$do$;