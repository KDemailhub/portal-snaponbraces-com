-- Tidy: not-signed-in visitors never had a usable policy on these tables.
REVOKE ALL ON public.circles FROM anon;
REVOKE ALL ON public.circle_members FROM anon;
REVOKE ALL ON public.circle_resources FROM anon;

-- Admin-only helper: create / remove the temporary manager membership the test
-- needs. Kept SECURITY DEFINER so the test itself can stay SECURITY INVOKER.
CREATE OR REPLACE FUNCTION public.circle_test_manager_link(_org uuid, _user uuid, _create boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE _id uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;
  IF _create THEN
    INSERT INTO public.entity_users (user_id, org_id, role) VALUES (_user, _org, 'manager')
    RETURNING id INTO _id;
    RETURN _id;
  END IF;
  DELETE FROM public.entity_users
   WHERE user_id = _user AND org_id = _org AND role = 'manager';
  RETURN NULL;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.circle_test_manager_link(uuid, uuid, boolean) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.circle_test_manager_link(uuid, uuid, boolean) TO authenticated, service_role;

-- The self-test, now SECURITY INVOKER so every statement passes through the
-- real row policies. Identity is switched by rewriting request.jwt.claims for
-- the transaction, which is what auth.uid() reads — no role switch needed.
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
  _entity uuid;
  _circle uuid;
  _nonlead uuid;
  _mgr uuid;
  _visible int;
  _n int;
BEGIN
  _admin := auth.uid();
  IF NOT public.has_role(_admin, 'admin') THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;
  _claims := current_setting('request.jwt.claims', true);

  SELECT id INTO _org FROM public.organisations ORDER BY created_at LIMIT 1;
  SELECT id INTO _entity FROM public.settings_entities WHERE is_deleted = false LIMIT 1;

  INSERT INTO public.circles (org_id, name, kind, created_by)
  VALUES (_org, 'selftest-circle-' || substr(gen_random_uuid()::text, 1, 8), 'custom', _admin)
  RETURNING id INTO _circle;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'valid entity member accepted', true, _entity::text;
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'valid entity member accepted', false, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'duplicate member refused', false, 'second insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'duplicate member refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    VALUES (_circle, 'entity', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'invalid member_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'invalid member_id refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_resources (circle_id, resource_type, resource_id)
    VALUES (_circle, 'tool', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'invalid resource_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'invalid resource_id refused', true, SQLERRM;
  END;

  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    SELECT _circle, 'patient', p.id FROM public.patients p WHERE p.archived_at IS NULL LIMIT 1;
    RETURN QUERY SELECT 'patient membership disabled', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'patient membership disabled', true, SQLERRM;
  END;

  RETURN QUERY
    SELECT 'orphan report clean', count(*) = 0, count(*)::text || ' orphan(s)'
    FROM public.circle_integrity_report() r WHERE r.circle_id = _circle;

  -- pick an account holding no role in this org
  SELECT p.user_id INTO _nonlead
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND public.org_role_of(p.user_id, _org) IS NULL
  LIMIT 1;

  IF _nonlead IS NULL THEN
    RETURN QUERY SELECT 'non-lead reads zero rows', false, 'no spare account to test with';
    RETURN QUERY SELECT 'manager coverage', false, 'no spare account to test with';
  ELSE
    -- ===== as an outsider (real RLS, identity switched) =====
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', _nonlead::text, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO _visible FROM public.circles c WHERE c.id = _circle;
    PERFORM set_config('request.jwt.claims', _claims, true);
    RETURN QUERY SELECT 'non-lead reads zero rows', _visible = 0,
      'outsider ' || _nonlead::text || ' read ' || _visible || ' row(s)';

    -- ===== as a manager of this org =====
    _mgr := _nonlead;
    PERFORM public.circle_test_manager_link(_org, _mgr, true);
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);

    BEGIN
      SELECT count(*) INTO _visible FROM public.circles c WHERE c.id = _circle;
      RETURN QUERY SELECT 'manager CAN read circles', _visible = 1, 'manager read ' || _visible || ' row(s)';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CAN read circles', false, SQLERRM;
    END;

    BEGIN
      SELECT count(*) INTO _visible FROM public.circle_members m WHERE m.circle_id = _circle;
      RETURN QUERY SELECT 'manager CAN read members', _visible = 1, 'manager read ' || _visible || ' member row(s)';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CAN read members', false, SQLERRM;
    END;

    BEGIN
      INSERT INTO public.circle_members (circle_id, member_type, member_id)
      VALUES (_circle, 'user', _mgr);
      RETURN QUERY SELECT 'manager CAN add a member', true, 'user member added';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CAN add a member', false, SQLERRM;
    END;

    BEGIN
      DELETE FROM public.circle_members
       WHERE circle_id = _circle AND member_type = 'user' AND member_id = _mgr;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager CAN remove a member', _n = 1, _n || ' row(s) removed';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CAN remove a member', false, SQLERRM;
    END;

    BEGIN
      INSERT INTO public.circles (org_id, name, kind) VALUES (_org, 'manager-should-fail', 'custom');
      RETURN QUERY SELECT 'manager CANNOT create a circle', false, 'insert succeeded';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CANNOT create a circle', true, SQLERRM;
    END;

    BEGIN
      UPDATE public.circles SET name = 'manager-renamed' WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager CANNOT rename a circle', _n = 0, _n || ' row(s) updated';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CANNOT rename a circle', true, SQLERRM;
    END;

    BEGIN
      UPDATE public.circles SET is_deleted = true WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager CANNOT delete a circle', _n = 0, _n || ' row(s) marked deleted';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager CANNOT delete a circle', true, SQLERRM;
    END;

    BEGIN
      DELETE FROM public.circles WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'hard delete has no path at all', _n = 0, _n || ' row(s) hard-deleted';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'hard delete has no path at all', true, SQLERRM;
    END;

    -- back to the admin identity
    PERFORM set_config('request.jwt.claims', _claims, true);
    PERFORM public.circle_test_manager_link(_org, _mgr, false);
    RETURN QUERY SELECT 'temporary manager membership removed',
      NOT EXISTS (SELECT 1 FROM public.entity_users
                   WHERE user_id = _mgr AND org_id = _org AND role = 'manager'),
      'entity_users row deleted';
  END IF;

  -- cleanup as admin: soft delete is the app path, but the test must leave no
  -- trace, so the row itself is removed with elevated rights.
  PERFORM public.circle_test_cleanup(_circle);

  RETURN QUERY
    SELECT 'cleanup left nothing behind',
           NOT EXISTS (SELECT 1 FROM public.circles WHERE id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.circle_members WHERE circle_id = _circle),
           'circle and its members removed';
END;
$function$;

CREATE OR REPLACE FUNCTION public.circle_test_cleanup(_circle uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;
  DELETE FROM public.circle_resources WHERE circle_id = _circle;
  DELETE FROM public.circle_members WHERE circle_id = _circle;
  DELETE FROM public.circles WHERE id = _circle;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.circle_test_cleanup(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.circle_test_cleanup(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.circle_turn1_selftest() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.circle_turn1_selftest() TO authenticated, service_role;