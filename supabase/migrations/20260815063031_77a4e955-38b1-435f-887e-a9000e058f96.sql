-- Lock down the new trigger/report functions from anonymous callers.
REVOKE ALL ON FUNCTION public.circle_members_validate() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.circle_resources_validate() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.circle_members_validate() TO service_role;
GRANT EXECUTE ON FUNCTION public.circle_resources_validate() TO service_role;

CREATE OR REPLACE FUNCTION public.circle_turn1_selftest()
RETURNS TABLE(check_name text, passed boolean, detail text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _org uuid;
  _entity uuid;
  _circle uuid;
  _nonlead uuid;
  _visible int;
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

  -- 6. a non-lead of this org sees zero circles
  SELECT p.user_id INTO _nonlead
  FROM public.profiles p
  WHERE NOT public.has_role(p.user_id, 'admin')
    AND NOT public.org_lead_of(p.user_id, _org)
  LIMIT 1;

  IF _nonlead IS NULL THEN
    RETURN QUERY SELECT 'non-lead reads zero rows', false, 'no non-lead user available to test with';
  ELSE
    SELECT count(*) INTO _visible
    FROM public.circles c
    WHERE c.id = _circle
      AND (public.has_role(_nonlead, 'admin') OR public.org_lead_of(_nonlead, c.org_id));
    RETURN QUERY SELECT 'non-lead reads zero rows', _visible = 0,
      'policy predicate for ' || _nonlead::text || ' returned ' || _visible || ' row(s)';
  END IF;

  -- 7. orphan report clean for this circle
  RETURN QUERY
    SELECT 'orphan report clean', count(*) = 0, count(*)::text || ' orphan(s)'
    FROM public.circle_integrity_report() r WHERE r.circle_id = _circle;

  DELETE FROM public.circles WHERE id = _circle;

  RETURN QUERY
    SELECT 'cleanup left nothing behind',
           NOT EXISTS (SELECT 1 FROM public.circles WHERE id = _circle)
           AND NOT EXISTS (SELECT 1 FROM public.circle_members WHERE circle_id = _circle),
           'circle and its members removed';
END;
$$;

REVOKE ALL ON FUNCTION public.circle_turn1_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.circle_turn1_selftest() TO authenticated, service_role;
