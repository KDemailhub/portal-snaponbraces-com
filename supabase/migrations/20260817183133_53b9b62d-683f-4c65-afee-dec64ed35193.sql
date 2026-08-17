-- ============================================================
-- Turn A: organisation object becomes editable by platform admins
-- ============================================================

-- How many live records does one organisation hold inside one module?
-- Used by the confirmation dialog so a disable warning states a real count
-- instead of a generic caution. Projects are resolved through the identity
-- links (clinic/doctor/lab/company -> settings_entities.org_id).
CREATE OR REPLACE FUNCTION public.org_module_live_count(_org uuid, _module text)
RETURNS bigint
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_n bigint := 0;
BEGIN
  IF _org IS NULL OR _module IS NULL THEN RETURN 0; END IF;

  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND public.org_lead_of(auth.uid(), _org) IS NOT TRUE THEN
    RAISE EXCEPTION 'org_module_live_count: not permitted for this organisation';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _omlc_noop(x int);

  IF _module = 'production' THEN
    SELECT count(*) INTO v_n FROM public.production_jobs j
     WHERE COALESCE(j.is_deleted, false) = false
       AND j.status NOT IN ('completed','cancelled','delivered')
       AND j.patient_id IN (SELECT id FROM public.org_project_ids(_org));

  ELSIF _module = 'invoicing' THEN
    SELECT count(*) INTO v_n FROM public.invoices i
     WHERE COALESCE(i.is_deleted, false) = false
       AND i.status NOT IN ('paid','cancelled','rejected')
       AND i.patient_id IN (SELECT id FROM public.org_project_ids(_org));

  ELSIF _module = 'appointments' THEN
    SELECT count(*) INTO v_n FROM public.appointments a
     WHERE COALESCE(a.is_deleted, false) = false
       AND a.status NOT IN ('cancelled','completed','no_show')
       AND a.patient_id IN (SELECT id FROM public.org_project_ids(_org));

  ELSIF _module = 'clinical' THEN
    SELECT count(*) INTO v_n FROM public.clinical_notes n
     WHERE COALESCE(n.is_deleted, false) = false
       AND n.patient_id IN (SELECT id FROM public.org_project_ids(_org));

  ELSIF _module = 'knowledge' THEN
    SELECT count(*) INTO v_n FROM public.kb_documents d WHERE d.org_id = _org;

  ELSIF _module = 'tools' THEN
    SELECT count(*) INTO v_n FROM public.tools t
     WHERE t.org_id = _org AND COALESCE(t.is_deleted, false) = false;

  ELSIF _module = 'finance' THEN
    SELECT (SELECT count(*) FROM public.fee_schedules f WHERE f.org_id = _org AND COALESCE(f.is_active, true))
         + (SELECT count(*) FROM public.party_finance_terms p WHERE p.org_id = _org AND COALESCE(p.is_active, true))
      INTO v_n;

  ELSIF _module = 'crm' THEN
    SELECT count(*) INTO v_n FROM public.settings_entities e
     WHERE e.org_id = _org AND COALESCE(e.is_deleted, false) = false;

  ELSE
    v_n := 0;
  END IF;

  RETURN COALESCE(v_n, 0);
END;
$function$;

-- Helper: the projects that resolve through one organisation.
CREATE OR REPLACE FUNCTION public.org_project_ids(_org uuid)
RETURNS TABLE(id uuid)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT p.id
    FROM public.patients p
   WHERE p.archived_at IS NULL
     AND EXISTS (
       SELECT 1 FROM public.settings_entities e
        WHERE e.org_id = _org
          AND e.id IN (p.clinic_id, p.doctor_id, p.lab_id, p.company_id)
     )
$function$;

-- Switch one module for one organisation. Platform admin only: an org owner
-- must ask, because a disabled module denies BEFORE the admin short-circuit in
-- has_permission and would otherwise let a tenant lock out the platform.
-- 'settings' is ungateable in org_module_enabled, so an admin can always reach
-- Workspace Setup and switch a module back on.
CREATE OR REPLACE FUNCTION public.set_org_module(_org_id uuid, _module text, _enabled boolean)
RETURNS public.org_modules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_prev boolean;
  v_row public.org_modules;
  v_org_name text;
  v_live bigint;
BEGIN
  IF v_caller IS NULL OR public.has_role(v_caller, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a platform administrator can change an organisation''s modules';
  END IF;

  SELECT name INTO v_org_name FROM public.organisations WHERE id = _org_id;
  IF v_org_name IS NULL THEN
    RAISE EXCEPTION 'Unknown organisation';
  END IF;

  IF _module IS NULL OR btrim(_module) = '' THEN
    RAISE EXCEPTION 'A module is required';
  END IF;

  IF _module = 'settings' AND _enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Settings cannot be switched off — it is the way back in';
  END IF;

  SELECT enabled INTO v_prev FROM public.org_modules
   WHERE org_id = _org_id AND module = _module;

  INSERT INTO public.org_modules (org_id, module, enabled)
  VALUES (_org_id, _module, _enabled)
  ON CONFLICT (org_id, module) DO UPDATE
    SET enabled = EXCLUDED.enabled, updated_at = now()
  RETURNING * INTO v_row;

  v_live := public.org_module_live_count(_org_id, _module);

  INSERT INTO public.audit_logs
    (action, target_type, target_id, target_name, user_id, user_name,
     details, old_value, new_value, severity, actor_type)
  VALUES
    (CASE WHEN _enabled THEN 'module.enabled' ELSE 'module.disabled' END,
     'organisation', _org_id::text, v_org_name || ' · ' || _module,
     v_caller::text,
     COALESCE((SELECT display_name FROM public.profiles WHERE user_id = v_caller), 'platform admin'),
     'Module ' || _module || (CASE WHEN _enabled THEN ' enabled' ELSE ' disabled' END)
       || ' for ' || v_org_name || ' (' || v_live || ' live records)',
     COALESCE(v_prev::text, 'unset'), _enabled::text,
     CASE WHEN _enabled THEN 'warning' ELSE 'critical' END, 'user');

  PERFORM public.emit_event('organisation.module_changed', 'organisation', _org_id, NULL,
    jsonb_build_object('module', _module, 'enabled', _enabled,
                       'previous', v_prev, 'live_records', v_live), v_caller);

  RETURN v_row;
END;
$function$;

-- Edit an organisation's identity. Platform admin only; audit-logged with the
-- exact before/after so a rename is reversible from the log.
CREATE OR REPLACE FUNCTION public.update_organisation(
  _org_id uuid,
  _name text DEFAULT NULL,
  _slug text DEFAULT NULL,
  _kind text DEFAULT NULL,
  _is_default boolean DEFAULT NULL
)
RETURNS public.organisations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_before public.organisations;
  v_after public.organisations;
  v_name text;
  v_slug text;
  v_kind text;
  v_default boolean;
BEGIN
  IF v_caller IS NULL OR public.has_role(v_caller, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a platform administrator can edit an organisation';
  END IF;

  SELECT * INTO v_before FROM public.organisations WHERE id = _org_id;
  IF v_before.id IS NULL THEN
    RAISE EXCEPTION 'Unknown organisation';
  END IF;

  v_name   := COALESCE(NULLIF(btrim(_name), ''), v_before.name);
  v_slug   := COALESCE(NULLIF(btrim(_slug), ''), v_before.slug, public._slugify(v_name));
  v_kind   := COALESCE(NULLIF(btrim(_kind), ''), v_before.kind);
  v_default := COALESCE(_is_default, v_before.is_default);

  IF v_kind NOT IN ('clinic','lab','clinic_lab','platform') THEN
    RAISE EXCEPTION 'Unknown organisation kind: %', v_kind;
  END IF;

  IF EXISTS (SELECT 1 FROM public.organisations
              WHERE id <> _org_id AND lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION 'An organisation named "%" already exists', v_name;
  END IF;

  IF EXISTS (SELECT 1 FROM public.organisations
              WHERE id <> _org_id AND lower(COALESCE(slug,'')) = lower(v_slug)) THEN
    RAISE EXCEPTION 'The short code "%" is already used by another organisation', v_slug;
  END IF;

  -- Exactly one default tenant.
  IF v_default AND NOT v_before.is_default THEN
    UPDATE public.organisations SET is_default = false WHERE is_default AND id <> _org_id;
  ELSIF NOT v_default AND v_before.is_default THEN
    RAISE EXCEPTION 'Make another organisation the default first — the deployment needs one';
  END IF;

  UPDATE public.organisations
     SET name = v_name, slug = v_slug, kind = v_kind, is_default = v_default
   WHERE id = _org_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs
    (action, target_type, target_id, target_name, user_id, user_name,
     details, old_value, new_value, severity, actor_type)
  VALUES
    ('organisation.updated', 'organisation', _org_id::text, v_after.name,
     v_caller::text,
     COALESCE((SELECT display_name FROM public.profiles WHERE user_id = v_caller), 'platform admin'),
     'Organisation profile edited',
     jsonb_build_object('name', v_before.name, 'slug', v_before.slug, 'kind', v_before.kind, 'is_default', v_before.is_default)::text,
     jsonb_build_object('name', v_after.name, 'slug', v_after.slug, 'kind', v_after.kind, 'is_default', v_after.is_default)::text,
     'warning', 'user');

  PERFORM public.emit_event('organisation.updated', 'organisation', _org_id, NULL,
    jsonb_build_object('name', v_after.name, 'kind', v_after.kind), v_caller);

  RETURN v_after;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_org_module(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_organisation(uuid, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_module_live_count(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_project_ids(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_org_module(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_organisation(uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_module_live_count(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_project_ids(uuid) TO authenticated;