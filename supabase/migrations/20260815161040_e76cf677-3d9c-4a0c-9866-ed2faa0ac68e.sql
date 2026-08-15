CREATE OR REPLACE FUNCTION public.circle_turn5_checks()
 RETURNS TABLE(check_name text, passed boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _admin uuid := auth.uid();
  _entity uuid; _circle uuid; _patient uuid; _probe uuid; _before boolean; _after boolean; _removed boolean;
BEGIN
  IF NOT COALESCE(public.has_role(_admin, 'admin'), false) THEN
    RAISE EXCEPTION 'not permitted: platform admin only';
  END IF;

  -- NULL-safety: a user with no rows anywhere must get false, never NULL.
  RETURN QUERY SELECT 'T5 can_access_patient never returns NULL',
    (SELECT public.can_access_patient('00000000-0000-0000-0000-0000000000fe',
                                      (SELECT id FROM public.patients LIMIT 1))) IS NOT NULL
    AND (SELECT public.can_access_patient('00000000-0000-0000-0000-0000000000fe',
                                      (SELECT id FROM public.patients LIMIT 1))) = false,
    'unknown user resolves to false';

  -- pick an auto-Circle whose entity actually holds projects
  SELECT c.source_entity_id, c.id, p.id
    INTO _entity, _circle, _patient
    FROM public.circles c
    JOIN public.patients p
      ON c.source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)
   WHERE c.is_deleted = false AND c.source_entity_id IS NOT NULL AND p.archived_at IS NULL
   LIMIT 1;

  IF _circle IS NULL THEN
    RETURN QUERY SELECT 'T5 circle member gains the project', false, 'no auto-Circle with projects to test against';
    RETURN;
  END IF;

  -- a user with no existing access to that project
  SELECT pr.user_id INTO _probe
    FROM public.profiles pr
   WHERE NOT COALESCE(public.has_role(pr.user_id, 'admin'), false)
     AND public.can_access_patient(pr.user_id, _patient) = false
     AND NOT EXISTS (SELECT 1 FROM public.circle_members m
                      WHERE m.circle_id = _circle AND m.member_type = 'user' AND m.member_id = pr.user_id)
   LIMIT 1;

  IF _probe IS NULL THEN
    RETURN QUERY SELECT 'T5 circle member gains the project', false, 'no spare account without access';
    RETURN;
  END IF;

  _before := public.can_access_patient(_probe, _patient);
  INSERT INTO public.circle_members (circle_id, member_type, member_id) VALUES (_circle, 'user', _probe);
  _after := public.can_access_patient(_probe, _patient);
  DELETE FROM public.circle_members
   WHERE circle_id = _circle AND member_type = 'user' AND member_id = _probe;
  _removed := public.can_access_patient(_probe, _patient);

  RETURN QUERY SELECT 'T5 non-member does NOT see the project', _before = false, 'before join: ' || _before::text;
  RETURN QUERY SELECT 'T5 circle member gains the project', _after = true, 'after join: ' || _after::text;
  RETURN QUERY SELECT 'T5 leaving the circle removes it again', _removed = false, 'after leave: ' || _removed::text;
  RETURN QUERY SELECT 'T5 cleanup left nothing behind',
    NOT EXISTS (SELECT 1 FROM public.circle_members
                 WHERE circle_id = _circle AND member_type = 'user' AND member_id = _probe),
    'probe membership removed';
END $function$;

REVOKE ALL ON FUNCTION public.circle_turn5_checks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.circle_turn5_checks() TO authenticated, service_role;