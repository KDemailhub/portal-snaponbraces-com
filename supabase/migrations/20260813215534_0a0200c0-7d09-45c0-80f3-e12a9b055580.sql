CREATE OR REPLACE FUNCTION public.identity_writes_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _res jsonb := '{}'::jsonb;
  _uid uuid;
  _pid uuid;
  _entity text;
  _ok boolean;
  _err text;
  _new uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  SELECT se.entity_name INTO _entity
  FROM public.settings_entities se
  WHERE coalesce(se.is_deleted,false)=false AND se.entity_type='clinic'
  GROUP BY se.entity_name HAVING count(*)=1
  ORDER BY 1 LIMIT 1;

  SELECT p.user_id INTO _uid FROM public.profiles p ORDER BY p.created_at LIMIT 1;
  SELECT pt.id INTO _pid FROM public.patients pt ORDER BY pt.created_at LIMIT 1;

  -- patients
  BEGIN
    INSERT INTO public.patients (patient_name, clinic_name, doctor_name)
    VALUES ('__selftest__', _entity, '__selftest_doctor__') RETURNING id INTO _new;
    _ok := true; _err := null;
    RAISE EXCEPTION 'rollback_selftest';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'rollback_selftest' THEN _ok := true; _err := null;
    ELSE _ok := false; _err := SQLERRM; END IF;
  END;
  _res := _res || jsonb_build_object('patients', jsonb_build_object('ok', _ok, 'error', _err));

  -- case_requests
  BEGIN
    INSERT INTO public.case_requests (patient_name, user_id, clinic_name)
    VALUES ('__selftest__', _uid, _entity) RETURNING id INTO _new;
    RAISE EXCEPTION 'rollback_selftest';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'rollback_selftest' THEN _ok := true; _err := null;
    ELSE _ok := false; _err := SQLERRM; END IF;
  END;
  _res := _res || jsonb_build_object('case_requests', jsonb_build_object('ok', _ok, 'error', _err));

  -- appointments
  BEGIN
    INSERT INTO public.appointments (patient_id, provider_id, appointment_date, start_time, provider_name)
    VALUES (_pid, _uid, current_date, '10:00', _entity) RETURNING id INTO _new;
    RAISE EXCEPTION 'rollback_selftest';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'rollback_selftest' THEN _ok := true; _err := null;
    ELSE _ok := false; _err := SQLERRM; END IF;
  END;
  _res := _res || jsonb_build_object('appointments', jsonb_build_object('ok', _ok, 'error', _err));

  -- user_assignments
  BEGIN
    INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value)
    VALUES (_uid, 'clinic', _entity) RETURNING id INTO _new;
    RAISE EXCEPTION 'rollback_selftest';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'rollback_selftest' THEN _ok := true; _err := null;
    ELSE _ok := false; _err := SQLERRM; END IF;
  END;
  _res := _res || jsonb_build_object('user_assignments', jsonb_build_object('ok', _ok, 'error', _err));

  -- resolver sanity: exactly-one -> id, ambiguous/absent -> null
  _res := _res || jsonb_build_object(
    'resolver', jsonb_build_object(
      'exact_match_resolves', public.resolve_entity_id('clinic', _entity) IS NOT NULL,
      'unknown_returns_null', public.resolve_entity_id('clinic', '__no_such_entity__') IS NULL,
      'blank_returns_null', public.resolve_entity_id('clinic', '') IS NULL
    ),
    'sample_entity', _entity
  );

  RETURN _res;
END $$;

REVOKE ALL ON FUNCTION public.identity_writes_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.identity_writes_selftest() TO authenticated;