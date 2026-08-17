-- ============================================================
-- Turn B: per-person assignment editor + org role management
-- ============================================================

-- 1. Org role cap. An organisation role may never exceed what the person's
--    GLOBAL role supports. Existing rows are grandfathered: the cap is only
--    enforced on change.
CREATE OR REPLACE FUNCTION public.org_role_cap(_global_role text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE COALESCE(_global_role, '')
    WHEN 'admin'  THEN 'owner'   -- platform admin: any org role
    WHEN 'lab'    THEN 'owner'   -- tenant principals lead their own tenant
    WHEN 'clinic' THEN 'owner'
    WHEN 'user'   THEN 'viewer'  -- no operational role at all: read-only
    WHEN ''       THEN 'viewer'
    ELSE 'member'                -- every operational seat: member at most
  END
$$;

CREATE OR REPLACE FUNCTION public.org_role_rank(_role text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE COALESCE(_role,'') WHEN 'owner' THEN 4 WHEN 'admin' THEN 3
                                 WHEN 'member' THEN 2 WHEN 'manager' THEN 2
                                 WHEN 'viewer' THEN 1 ELSE 0 END
$$;

-- 2. Live preview: how many projects would this assignment grant THIS person?
CREATE OR REPLACE FUNCTION public.assignment_grant_preview(
  _user uuid, _type text, _value text, _entity_id uuid
) RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_global text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND NOT EXISTS (
       SELECT 1 FROM public.organisations o
        WHERE public.org_lead_of(auth.uid(), o.id)
     ) THEN
    RAISE EXCEPTION 'Not permitted to preview access';
  END IF;

  SELECT role::text INTO v_global FROM public.user_roles WHERE user_id = _user LIMIT 1;
  RETURN public.provision_preview_access(COALESCE(v_global,'user'), _type, _value, _entity_id);
END;
$$;

-- 3. Create or edit one assignment.
--    Refuses: unknown type, record-type mismatch, missing target, and (unless
--    explicitly overridden) an assignment that would grant zero projects.
CREATE OR REPLACE FUNCTION public.set_user_assignment(
  _user uuid,
  _type text,
  _value text DEFAULT NULL,
  _entity_id uuid DEFAULT NULL,
  _expires timestamptz DEFAULT NULL,
  _is_primary boolean DEFAULT false,
  _assignment_id uuid DEFAULT NULL,
  _reason text DEFAULT NULL,
  _allow_zero boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_platform boolean := public.has_role(auth.uid(), 'admin');
  v_target_global text;
  v_entity public.settings_entities;
  v_before jsonb;
  v_after jsonb;
  v_before_count int;
  v_after_count int;
  v_preview int;
  v_id uuid;
  v_org uuid;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  IF _type NOT IN ('clinic','lab','company','doctor','patient') THEN
    RAISE EXCEPTION 'Unknown assignment type: %', _type;
  END IF;

  SELECT role::text INTO v_target_global FROM public.user_roles WHERE user_id = _user LIMIT 1;
  IF v_target_global = 'admin' AND NOT v_platform THEN
    RAISE EXCEPTION 'Only a platform administrator can edit a platform administrator''s access';
  END IF;

  -- Target record must exist and its TYPE must match the assignment type.
  IF _type = 'patient' THEN
    IF _value IS NULL OR NOT EXISTS (SELECT 1 FROM public.patients WHERE id::text = _value) THEN
      RAISE EXCEPTION 'Project assignment must point at an existing project';
    END IF;
  ELSE
    IF _entity_id IS NULL THEN
      RAISE EXCEPTION 'A % assignment must point at a % record, not just a name', _type, _type;
    END IF;
    SELECT * INTO v_entity FROM public.settings_entities WHERE id = _entity_id;
    IF v_entity.id IS NULL OR v_entity.is_deleted THEN
      RAISE EXCEPTION 'That record does not exist (or was deleted)';
    END IF;
    IF v_entity.entity_type <> _type THEN
      RAISE EXCEPTION 'Type mismatch: a % assignment cannot point at a % record (%)',
        _type, v_entity.entity_type, v_entity.entity_name;
    END IF;
    v_org := v_entity.org_id;
    _value := COALESCE(_value, v_entity.entity_name);
  END IF;

  -- Authority: platform admin anywhere; otherwise owner/admin of the
  -- organisation that owns the target record.
  IF NOT v_platform THEN
    IF v_org IS NULL OR NOT public.org_lead_of(v_caller, v_org) THEN
      RAISE EXCEPTION 'Only a platform administrator, or an owner/admin of the organisation that owns this record, can change this assignment';
    END IF;
  END IF;

  SELECT count(*)::int INTO v_before_count
    FROM public.patients pt
   WHERE pt.archived_at IS NULL AND public.can_access_patient(_user, pt.id);

  v_preview := public.provision_preview_access(COALESCE(v_target_global,'user'), _type, _value, _entity_id);
  IF COALESCE(v_preview, 0) = 0 AND _allow_zero IS NOT TRUE THEN
    RAISE EXCEPTION 'ZERO_GRANT: This assignment grants access to 0 projects. Save anyway?';
  END IF;

  IF _assignment_id IS NOT NULL THEN
    SELECT to_jsonb(ua) INTO v_before FROM public.user_assignments ua WHERE ua.id = _assignment_id;
    IF v_before IS NULL THEN RAISE EXCEPTION 'That assignment no longer exists'; END IF;
    UPDATE public.user_assignments
       SET user_id = _user, assignment_type = _type, assignment_value = _value,
           assignment_entity_id = _entity_id, expires_at = _expires,
           is_primary = COALESCE(_is_primary, false)
     WHERE id = _assignment_id
     RETURNING id, to_jsonb(user_assignments.*) INTO v_id, v_after;
  ELSE
    INSERT INTO public.user_assignments
      (user_id, assignment_type, assignment_value, assignment_entity_id, expires_at, is_primary, assigned_by)
    VALUES (_user, _type, _value, _entity_id, _expires, COALESCE(_is_primary,false), v_caller)
    RETURNING id, to_jsonb(user_assignments.*) INTO v_id, v_after;
  END IF;

  -- One primary per entity, as the list UI promises.
  IF COALESCE(_is_primary,false) THEN
    UPDATE public.user_assignments
       SET is_primary = false
     WHERE id <> v_id AND assignment_type = _type
       AND COALESCE(assignment_entity_id::text, assignment_value) = COALESCE(_entity_id::text, _value);
  END IF;

  SELECT count(*)::int INTO v_after_count
    FROM public.patients pt
   WHERE pt.archived_at IS NULL AND public.can_access_patient(_user, pt.id);

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, old_values, new_values, severity)
  VALUES (v_caller,
          CASE WHEN _assignment_id IS NULL THEN 'assignment.created' ELSE 'assignment.updated' END,
          'user_assignments', v_id, v_before,
          COALESCE(v_after,'{}'::jsonb) || jsonb_build_object(
            'reason', _reason,
            'target_user', _user,
            'projects_before', v_before_count,
            'projects_after', v_after_count,
            'zero_grant_override', (COALESCE(v_preview,0) = 0)),
          CASE WHEN COALESCE(v_preview,0) = 0 THEN 'critical' ELSE 'warning' END);

  RETURN jsonb_build_object('ok', true, 'assignment_id', v_id,
                            'projects_before', v_before_count,
                            'projects_after', v_after_count,
                            'assignment_grants', COALESCE(v_preview,0));
END;
$$;

-- 4. Remove one assignment (same authority, same audit discipline).
CREATE OR REPLACE FUNCTION public.remove_user_assignment(_assignment_id uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_platform boolean := public.has_role(auth.uid(), 'admin');
  v_row public.user_assignments;
  v_org uuid;
  v_target_global text;
  v_before_count int;
  v_after_count int;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_row FROM public.user_assignments WHERE id = _assignment_id;
  IF v_row.id IS NULL THEN RETURN jsonb_build_object('ok', true, 'idempotent', true); END IF;

  SELECT role::text INTO v_target_global FROM public.user_roles WHERE user_id = v_row.user_id LIMIT 1;
  IF v_target_global = 'admin' AND NOT v_platform THEN
    RAISE EXCEPTION 'Only a platform administrator can edit a platform administrator''s access';
  END IF;

  SELECT se.org_id INTO v_org FROM public.settings_entities se WHERE se.id = v_row.assignment_entity_id;
  IF NOT v_platform AND (v_org IS NULL OR NOT public.org_lead_of(v_caller, v_org)) THEN
    RAISE EXCEPTION 'Only a platform administrator, or an owner/admin of the organisation that owns this record, can remove this assignment';
  END IF;

  SELECT count(*)::int INTO v_before_count FROM public.patients pt
   WHERE pt.archived_at IS NULL AND public.can_access_patient(v_row.user_id, pt.id);

  DELETE FROM public.user_assignments WHERE id = _assignment_id;

  SELECT count(*)::int INTO v_after_count FROM public.patients pt
   WHERE pt.archived_at IS NULL AND public.can_access_patient(v_row.user_id, pt.id);

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, old_values, new_values, severity)
  VALUES (v_caller, 'assignment.removed', 'user_assignments', _assignment_id, to_jsonb(v_row),
          jsonb_build_object('reason', _reason, 'target_user', v_row.user_id,
                             'projects_before', v_before_count, 'projects_after', v_after_count),
          'critical');

  RETURN jsonb_build_object('ok', true, 'projects_before', v_before_count, 'projects_after', v_after_count);
END;
$$;

-- 5. Organisation role management, with the escalation cap.
CREATE OR REPLACE FUNCTION public.set_org_role(_org uuid, _user uuid, _role text, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_platform boolean := public.has_role(auth.uid(), 'admin');
  v_caller_role text := COALESCE(public.org_role_of(auth.uid(), _org), '');
  v_current text := COALESCE(public.org_role_of(_user, _org), '');
  v_global text;
  v_cap text;
  v_owners int;
  v_rows int;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF _role NOT IN ('owner','admin','member','viewer') THEN
    RAISE EXCEPTION 'Unknown organisation role: %', _role;
  END IF;
  IF NOT v_platform AND v_caller_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'Only an organisation owner or admin can change roles here';
  END IF;

  -- Owner/admin, in either direction, is a platform-admin act.
  IF NOT v_platform AND (_role IN ('owner','admin') OR v_current IN ('owner','admin')) THEN
    RAISE EXCEPTION 'Setting or changing an owner/admin requires a platform administrator';
  END IF;

  -- Capped escalation: the org role may never exceed the global role.
  SELECT role::text INTO v_global FROM public.user_roles WHERE user_id = _user LIMIT 1;
  v_cap := public.org_role_cap(v_global);
  IF public.org_role_rank(_role) > public.org_role_rank(v_cap) THEN
    RAISE EXCEPTION 'Capped: a person whose global role is "%" can be at most "%" in an organisation. Raise their global role first.',
      COALESCE(v_global,'none'), v_cap;
  END IF;

  -- Never leave the organisation ownerless.
  IF v_current = 'owner' AND _role <> 'owner' THEN
    SELECT count(*) INTO v_owners FROM public.entity_users
     WHERE org_id = _org AND role = 'owner' AND removed_at IS NULL;
    IF v_owners <= 1 THEN
      RAISE EXCEPTION 'This is the only owner of the organisation; appoint another owner first';
    END IF;
  END IF;

  UPDATE public.entity_users
     SET role = _role, updated_at = now()
   WHERE user_id = _user AND org_id = _org AND removed_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows = 0 THEN
    INSERT INTO public.entity_users (user_id, org_id, role, is_primary)
    VALUES (_user, _org, _role, false);
  END IF;

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, old_values, new_values, severity)
  VALUES (v_caller, 'org_role.changed', 'entity_users', _user,
          jsonb_build_object('org_id', _org, 'role', NULLIF(v_current,'')),
          jsonb_build_object('org_id', _org, 'role', _role, 'cap', v_cap,
                             'global_role', v_global, 'reason', _reason),
          'critical');

  RETURN jsonb_build_object('ok', true, 'org_role', _role, 'cap', v_cap);
END;
$$;

REVOKE ALL ON FUNCTION public.assignment_grant_preview(uuid, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_user_assignment(uuid, text, text, uuid, timestamptz, boolean, uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_user_assignment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_org_role(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assignment_grant_preview(uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_assignment(uuid, text, text, uuid, timestamptz, boolean, uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_user_assignment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_org_role(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_role_cap(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_role_rank(text) TO authenticated;