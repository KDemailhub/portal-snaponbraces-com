CREATE OR REPLACE FUNCTION public.circle_turn1_selftest()
 RETURNS TABLE(check_name text, passed boolean, detail text)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  _admin uuid;
  _claims text;
  _org uuid;
  _org2 uuid;
  _entity uuid;
  _circle uuid;
  _nonlead uuid;
  _mgr uuid;
  _other uuid;
  _org2user uuid;
  _tool_null uuid;
  _tool_org uuid;
  _slug_null text;
  _slug_org text;
  _visible int;
  _n int;
BEGIN
  _admin := auth.uid();
  IF NOT public.has_role(_admin, 'admin') THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;
  _claims := current_setting('request.jwt.claims', true);

  SELECT id INTO _org FROM public.organisations ORDER BY created_at LIMIT 1;
  SELECT id INTO _org2 FROM public.organisations WHERE id <> _org ORDER BY created_at LIMIT 1;
  SELECT id INTO _entity FROM public.settings_entities WHERE is_deleted = false LIMIT 1;

  INSERT INTO public.circles (org_id, name, kind, created_by)
  VALUES (_org, 'selftest-circle-' || substr(gen_random_uuid()::text, 1, 8), 'custom', _admin)
  RETURNING id INTO _circle;

  -- ===== Turn 1 checks (original eight: the seven T1 lines below plus the
  -- closing 'cleanup left nothing behind' line) =====
  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'T1 valid entity member accepted', true, _entity::text;
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T1 valid entity member accepted', false, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'T1 duplicate member refused', false, 'second insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T1 duplicate member refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    VALUES (_circle, 'entity', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'T1 invalid member_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T1 invalid member_id refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_resources (circle_id, resource_type, resource_id)
    VALUES (_circle, 'tool', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'T1 invalid resource_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T1 invalid resource_id refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    SELECT _circle, 'patient', p.id FROM public.patients p WHERE p.archived_at IS NULL LIMIT 1;
    RETURN QUERY SELECT 'T1 patient membership disabled', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T1 patient membership disabled', true, SQLERRM;
  END;

  RETURN QUERY
    SELECT 'T1 orphan report clean', count(*) = 0, count(*)::text || ' orphan(s)'
    FROM public.circle_integrity_report() r WHERE r.circle_id = _circle;

  -- outsider: holds no role in ANY organisation
  SELECT p.user_id INTO _nonlead
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND NOT EXISTS (SELECT 1 FROM public.organisations o
                     WHERE public.org_role_of(p.user_id, o.id) IS NOT NULL)
  LIMIT 1;

  -- non-member: only needs to be outside this circle. An ordinary org role is
  -- fine (can_use_tool does not read org roles), but they must NOT belong to the
  -- entity that is a circle member, or they would inherit the grant legitimately.
  SELECT p.user_id INTO _other
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND p.user_id <> COALESCE(_nonlead, '00000000-0000-0000-0000-000000000000')
    AND NOT EXISTS (SELECT 1 FROM public.entity_users eu
                     WHERE eu.user_id = p.user_id AND eu.entity_id = _entity AND eu.removed_at IS NULL)
  ORDER BY p.created_at DESC
  LIMIT 1;

  SELECT p.user_id INTO _org2user
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND public.org_role_of(p.user_id, _org2) IS NOT NULL
  LIMIT 1;

  IF _nonlead IS NULL OR _other IS NULL THEN
    RETURN QUERY SELECT 'T1 non-lead reads zero rows', false,
      'no spare accounts: outsider=' || COALESCE(_nonlead::text,'none') || ' non-member=' || COALESCE(_other::text,'none');
    PERFORM public.circle_test_cleanup(_circle);
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _nonlead::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO _visible FROM public.circles c WHERE c.id = _circle;
  PERFORM set_config('request.jwt.claims', _claims, true);
  RETURN QUERY SELECT 'T1 non-lead reads zero rows', _visible = 0,
    'outsider ' || _nonlead::text || ' read ' || _visible || ' row(s)';

  -- ===== Turn 2 checks: manager authority =====
  _mgr := _nonlead;
  PERFORM public.circle_test_manager_link(_org, _mgr, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO _visible FROM public.circles c WHERE c.id = _circle;
  RETURN QUERY SELECT 'T2 manager CAN read circles', _visible = 1, 'read ' || _visible || ' row(s)';
  SELECT count(*) INTO _visible FROM public.circle_members m WHERE m.circle_id = _circle;
  RETURN QUERY SELECT 'T2 manager CAN read members', _visible = 1, 'read ' || _visible || ' member row(s)';

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'user', _mgr);
    RETURN QUERY SELECT 'T2 manager CAN add a member', true, 'user member added';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T2 manager CAN add a member', false, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circles (org_id, name, kind) VALUES (_org, 'manager-should-fail', 'custom');
    RETURN QUERY SELECT 'T2 manager CANNOT create a circle', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T2 manager CANNOT create a circle', true, SQLERRM;
  END;

  BEGIN
    UPDATE public.circles SET name = 'manager-renamed' WHERE id = _circle;
    GET DIAGNOSTICS _n = ROW_COUNT;
    RETURN QUERY SELECT 'T2 manager CANNOT rename a circle', _n = 0, _n || ' row(s) updated';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T2 manager CANNOT rename a circle', true, SQLERRM;
  END;

  BEGIN
    UPDATE public.circles SET is_deleted = true WHERE id = _circle;
    GET DIAGNOSTICS _n = ROW_COUNT;
    RETURN QUERY SELECT 'T2 manager CANNOT delete a circle', _n = 0, _n || ' row(s) marked deleted';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T2 manager CANNOT delete a circle', true, SQLERRM;
  END;

  BEGIN
    DELETE FROM public.circles WHERE id = _circle;
    GET DIAGNOSTICS _n = ROW_COUNT;
    RETURN QUERY SELECT 'T2 hard delete has no path at all', _n = 0, _n || ' row(s) hard-deleted';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T2 hard delete has no path at all', true, SQLERRM;
  END;

  PERFORM set_config('request.jwt.claims', _claims, true);

  -- ===== Turn 3 checks: resource assignment =====
  _slug_null := 'selftest-tool-null-' || substr(gen_random_uuid()::text, 1, 8);
  _slug_org  := 'selftest-tool-org-'  || substr(gen_random_uuid()::text, 1, 8);

  INSERT INTO public.tools (slug, title, kind, storage_path, category, visibility, org_id, created_by)
  VALUES (_slug_null, 'selftest platform tool', 'document', 'selftest/null', 'general', 'everyone', NULL, _admin)
  RETURNING id INTO _tool_null;
  INSERT INTO public.tools (slug, title, kind, storage_path, category, visibility, org_id, created_by)
  VALUES (_slug_org, 'selftest org tool', 'document', 'selftest/org', 'general', 'everyone', _org2, _admin)
  RETURNING id INTO _tool_org;

  RETURN QUERY SELECT 'T3 member does NOT have the tool before assignment',
    public.can_use_tool(_nonlead, _slug_null) = false, 'pre-assignment grant is false';

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);
  BEGIN
    INSERT INTO public.circle_resources (circle_id, resource_type, resource_id)
    VALUES (_circle, 'tool', _tool_null);
    RETURN QUERY SELECT 'T3 manager CAN assign a resource', true, 'tool assigned to circle';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'T3 manager CAN assign a resource', false, SQLERRM;
  END;
  PERFORM set_config('request.jwt.claims', _claims, true);

  RETURN QUERY SELECT 'T3 circle member GAINS the tool',
    public.can_use_tool(_mgr, _slug_null), 'can_use_tool for circle member ' || _mgr::text;
  RETURN QUERY SELECT 'T3 non-member does NOT gain the tool',
    public.can_use_tool(_other, _slug_null) = false, 'can_use_tool for non-member ' || _other::text;

  INSERT INTO public.tool_assignments (tool_code, scope, scope_id, created_by)
  VALUES (_slug_null, 'user', _other::text, _admin);
  RETURN QUERY SELECT 'T3 direct tool_assignment still works',
    public.can_use_tool(_other, _slug_null), 'direct assignment resolves unchanged';
  DELETE FROM public.tool_assignments WHERE tool_code = _slug_null;

  INSERT INTO public.circle_resources (circle_id, resource_type, resource_id)
  VALUES (_circle, 'tool', _tool_org);
  RETURN QUERY SELECT 'T3 foreign-org tool NOT granted through this circle',
    public.can_use_tool(_mgr, _slug_org) = false, 'org boundary holds';

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO _visible FROM public.tools WHERE slug = _slug_null;
  PERFORM set_config('request.jwt.claims', _claims, true);
  RETURN QUERY SELECT 'T3 NULL-org tool visible in World A', _visible = 1, _visible || ' row(s)';

  IF _org2user IS NULL THEN
    RETURN QUERY SELECT 'T3 NULL-org tool visible in World B', false, 'no non-admin account in the second World';
  ELSE
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', _org2user::text, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO _visible FROM public.tools WHERE slug = _slug_null;
    SELECT count(*) INTO _n FROM public.tools WHERE slug = _slug_org;
    PERFORM set_config('request.jwt.claims', _claims, true);
    RETURN QUERY SELECT 'T3 NULL-org tool visible in World B', _visible = 1, _visible || ' row(s)';
    RETURN QUERY SELECT 'T3 org-owned tool visible to its own World', _n = 1, _n || ' row(s)';
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO _visible FROM public.tools WHERE slug = _slug_org;
  PERFORM set_config('request.jwt.claims', _claims, true);
  RETURN QUERY SELECT 'T3 org-owned tool invisible from the other World', _visible = 0, _visible || ' row(s)';

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);
  DELETE FROM public.circle_resources WHERE circle_id = _circle AND resource_id = _tool_org;
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM set_config('request.jwt.claims', _claims, true);
  RETURN QUERY SELECT 'T3 manager CAN unassign a resource', _n = 1, _n || ' row(s) removed';

  RETURN QUERY
    SELECT 'T3 orphan report clean', count(*) = 0, count(*)::text || ' orphan(s)'
    FROM public.circle_integrity_report() r WHERE r.circle_id = _circle;

  -- ===== cleanup =====
  PERFORM public.circle_test_manager_link(_org, _mgr, false);
  PERFORM public.circle_test_cleanup(_circle);
  DELETE FROM public.tools WHERE id IN (_tool_null, _tool_org);

  RETURN QUERY
    SELECT 'cleanup left nothing behind',
           NOT EXISTS (SELECT 1 FROM public.circles WHERE id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.circle_members WHERE circle_id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.circle_resources WHERE circle_id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.tools WHERE slug IN (_slug_null, _slug_org))
           AND NOT EXISTS (SELECT 1 FROM public.tool_assignments WHERE tool_code IN (_slug_null, _slug_org))
           AND NOT EXISTS (SELECT 1 FROM public.entity_users
                            WHERE user_id = _mgr AND org_id = _org AND role = 'manager'),
           'circle, members, resources, temp tools, temp assignment and temp manager all removed';
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.circle_turn1_selftest() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.circle_turn1_selftest() TO authenticated, service_role;