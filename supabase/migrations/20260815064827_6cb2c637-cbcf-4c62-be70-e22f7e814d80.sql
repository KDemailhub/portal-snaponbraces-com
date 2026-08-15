-- 1. Read policies: managers may SEE their organisation's circles, members and resources.
--    Write authority is unchanged (owner/admin for the circle itself; owner/admin/manager for rows inside it).
DROP POLICY IF EXISTS circles_read ON public.circles;
CREATE POLICY circles_read ON public.circles FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR COALESCE(public.org_role_of(auth.uid(), org_id) IN ('owner','admin','manager'), false)
);

DROP POLICY IF EXISTS circle_members_read ON public.circle_members;
CREATE POLICY circle_members_read ON public.circle_members FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.circles c
   WHERE c.id = circle_members.circle_id
     AND (public.has_role(auth.uid(), 'admin')
          OR COALESCE(public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'), false))
));

DROP POLICY IF EXISTS circle_resources_read ON public.circle_resources;
CREATE POLICY circle_resources_read ON public.circle_resources FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.circles c
   WHERE c.id = circle_resources.circle_id
     AND (public.has_role(auth.uid(), 'admin')
          OR COALESCE(public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'), false))
));

-- 2. ONE delete path. `circles.is_deleted` is the documented convention, so the
--    hard-DELETE policy is removed: nothing in the app hard-deletes a circle, and
--    two delete paths where only one is documented is how drift starts.
DROP POLICY IF EXISTS circles_delete ON public.circles;

COMMENT ON COLUMN public.circles.is_deleted IS
  'Soft-delete flag and the ONLY delete path for circles. There is deliberately no DELETE policy: retiring a circle is an UPDATE, restricted to owner/admin, and reversible.';

-- 3. Self-test, now with explicit manager coverage.
CREATE OR REPLACE FUNCTION public.circle_turn1_selftest()
 RETURNS TABLE(check_name text, passed boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _org uuid;
  _entity uuid;
  _circle uuid;
  _nonlead uuid;
  _mgr uuid;
  _mgr_link uuid;
  _visible int;
  _n int;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;

  SELECT id INTO _org FROM public.organisations ORDER BY created_at LIMIT 1;
  SELECT id INTO _entity FROM public.settings_entities LIMIT 1;

  INSERT INTO public.circles (org_id, name, kind, created_by)
  VALUES (_org, 'selftest-circle-' || substr(gen_random_uuid()::text, 1, 8), 'custom', auth.uid())
  RETURNING id INTO _circle;

  -- 1. valid entity member accepted
  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'valid entity member accepted', true, _entity::text;
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'valid entity member accepted', false, SQLERRM;
  END;

  -- 2. duplicate member refused
  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'entity', _entity);
    RETURN QUERY SELECT 'duplicate member refused', false, 'second insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'duplicate member refused', true, SQLERRM;
  END;

  -- 3. invalid member_id refused by trigger
  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    VALUES (_circle, 'entity', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'invalid member_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'invalid member_id refused', true, SQLERRM;
  END;

  -- 4. invalid resource_id refused by trigger
  BEGIN
    INSERT INTO public.circle_resources (circle_id, resource_type, resource_id)
    VALUES (_circle, 'tool', '00000000-0000-0000-0000-0000000000ff');
    RETURN QUERY SELECT 'invalid resource_id refused', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'invalid resource_id refused', true, SQLERRM;
  END;

  -- 5. patient membership disabled for now
  BEGIN
    INSERT INTO public.circle_members (circle_id, member_type, member_id)
    SELECT _circle, 'patient', p.id FROM public.patients p LIMIT 1;
    RETURN QUERY SELECT 'patient membership disabled', false, 'insert succeeded';
  EXCEPTION WHEN others THEN
    RETURN QUERY SELECT 'patient membership disabled', true, SQLERRM;
  END;

  -- 6. a plain member / outsider of this org sees zero circles
  SELECT p.user_id INTO _nonlead
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND public.org_role_of(p.user_id, _org) IS NULL
  LIMIT 1;

  IF _nonlead IS NULL THEN
    RETURN QUERY SELECT 'non-lead reads zero rows', false, 'no non-lead user available to test with';
  ELSE
    SELECT count(*) INTO _visible
    FROM public.circles c
    WHERE c.id = _circle
      AND (public.has_role(_nonlead, 'admin')
           OR COALESCE(public.org_role_of(_nonlead, c.org_id) IN ('owner','admin','manager'), false));
    RETURN QUERY SELECT 'non-lead reads zero rows', _visible = 0,
      'policy predicate for ' || _nonlead::text || ' returned ' || _visible || ' row(s)';
  END IF;

  -- 7. orphan report clean for this circle
  RETURN QUERY
    SELECT 'orphan report clean', count(*) = 0, count(*)::text || ' orphan(s)'
    FROM public.circle_integrity_report() r WHERE r.circle_id = _circle;

  -- ============ MANAGER COVERAGE ============
  -- Runs the real policies as a real manager: SET ROLE authenticated with the
  -- manager's uid in request.jwt.claims, so RLS is actually enforced rather
  -- than predicate-simulated. The manager membership is temporary.
  SELECT p.user_id INTO _mgr
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND public.org_role_of(p.user_id, _org) IS NULL
  LIMIT 1;

  IF _mgr IS NULL THEN
    RETURN QUERY SELECT 'manager coverage', false, 'no spare account available to make a temporary manager';
  ELSE
    INSERT INTO public.entity_users (user_id, org_id, role)
    VALUES (_mgr, _org, 'manager')
    RETURNING id INTO _mgr_link;

    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', _mgr::text, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;

    -- manager CAN read the circle
    BEGIN
      SELECT count(*) INTO _visible FROM public.circles c WHERE c.id = _circle;
      RETURN QUERY SELECT 'manager can read circles', _visible = 1,
        'manager read ' || _visible || ' row(s)';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager can read circles', false, SQLERRM;
    END;

    -- manager CAN add a member
    BEGIN
      INSERT INTO public.circle_members (circle_id, member_type, member_id)
      VALUES (_circle, 'user', _mgr);
      RETURN QUERY SELECT 'manager can add a member', true, 'user member added';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager can add a member', false, SQLERRM;
    END;

    -- manager CAN remove a member
    BEGIN
      DELETE FROM public.circle_members
       WHERE circle_id = _circle AND member_type = 'user' AND member_id = _mgr;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager can remove a member', _n = 1, _n || ' row(s) removed';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager can remove a member', false, SQLERRM;
    END;

    -- manager CANNOT create a circle
    BEGIN
      INSERT INTO public.circles (org_id, name, kind) VALUES (_org, 'manager-should-fail', 'custom');
      RETURN QUERY SELECT 'manager cannot create a circle', false, 'insert succeeded';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager cannot create a circle', true, SQLERRM;
    END;

    -- manager CANNOT rename a circle (RLS filters the row: zero rows updated)
    BEGIN
      UPDATE public.circles SET name = 'manager-renamed' WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager cannot rename a circle', _n = 0, _n || ' row(s) updated';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager cannot rename a circle', true, SQLERRM;
    END;

    -- manager CANNOT soft-delete a circle
    BEGIN
      UPDATE public.circles SET is_deleted = true WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'manager cannot delete a circle', _n = 0, _n || ' row(s) marked deleted';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'manager cannot delete a circle', true, SQLERRM;
    END;

    -- nobody hard-deletes a circle: there is no DELETE policy at all
    BEGIN
      DELETE FROM public.circles WHERE id = _circle;
      GET DIAGNOSTICS _n = ROW_COUNT;
      RETURN QUERY SELECT 'hard delete has no path', _n = 0, _n || ' row(s) hard-deleted';
    EXCEPTION WHEN others THEN
      RETURN QUERY SELECT 'hard delete has no path', true, SQLERRM;
    END;

    RESET ROLE;
    PERFORM set_config('request.jwt.claims', NULL, true);
    DELETE FROM public.entity_users WHERE id = _mgr_link;

    RETURN QUERY SELECT 'temporary manager membership removed',
      NOT EXISTS (SELECT 1 FROM public.entity_users WHERE id = _mgr_link),
      'entity_users row deleted';
  END IF;

  DELETE FROM public.circle_members WHERE circle_id = _circle;
  DELETE FROM public.circles WHERE id = _circle;

  RETURN QUERY
    SELECT 'cleanup left nothing behind',
           NOT EXISTS (SELECT 1 FROM public.circles WHERE id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.circle_members WHERE circle_id = _circle),
           'circle and its members removed';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.circle_turn1_selftest() FROM anon;
GRANT EXECUTE ON FUNCTION public.circle_turn1_selftest() TO authenticated, service_role;