DO $mig$
DECLARE pre_sum text; post_sum text; pre_g bigint; post_g bigint;
BEGIN
  -- Audit row: pass 3 produced zero automatic links (a=0, b=30 blank, c=2 already queued).
  INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
  VALUES (gen_random_uuid(), 'patients', '00000000-0000-0000-0000-000000000000'::uuid, 'pass3_noop', NULL, NULL,
          'pass3 2026-08-19: auto-linked 0; blank 30; review 2 (Liam Hayes clinic/doctor, demo data). No writes.');

  -- BEFORE snapshot
  DELETE FROM public.access_parity_snapshots WHERE label = 'pre_fallback_delete';
  INSERT INTO public.access_parity_snapshots (label, kind, user_id, patient_id, granted)
  SELECT 'pre_fallback_delete', 'project', u.id, pt.id, public.can_access_patient(u.id, pt.id)
  FROM auth.users u CROSS JOIN public.patients pt;

  -- Remove the name-fallback branch: ID + patient + Circle only.
  CREATE OR REPLACE FUNCTION public.can_access_patient(_user_id uuid, _patient_id uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $fn$
    SELECT EXISTS (
      SELECT 1 FROM patients p
      WHERE p.id = _patient_id
      AND (
        p.user_id = _user_id
        OR p.primary_user_id = _user_id
        OR p.secondary_user_id = _user_id
        OR EXISTS (
          SELECT 1 FROM user_assignments ua
          WHERE ua.user_id = _user_id
          AND (ua.expires_at IS NULL OR ua.expires_at > now())
          AND (
            (ua.assignment_entity_id IS NOT NULL AND (
                 (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = p.clinic_id)
              OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = p.lab_id)
              OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = p.company_id)
              OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = p.doctor_id)
            ))
            OR (ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text)
          )
        )
        OR EXISTS (
          SELECT 1
            FROM public.circles c
            JOIN public.circle_members m ON m.circle_id = c.id
           WHERE c.is_deleted = false
             AND c.source_entity_id IS NOT NULL
             AND c.source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)
             AND (
                  (m.member_type = 'user' AND m.member_id = _user_id)
               OR (m.member_type = 'entity' AND EXISTS (
                     SELECT 1 FROM public.entity_users eu
                      WHERE eu.user_id = _user_id
                        AND eu.entity_id = m.member_id
                        AND eu.removed_at IS NULL))
             )
        )
      )
    )
  $fn$;

  -- AFTER snapshot
  DELETE FROM public.access_parity_snapshots WHERE label = 'post_fallback_delete';
  INSERT INTO public.access_parity_snapshots (label, kind, user_id, patient_id, granted)
  SELECT 'post_fallback_delete', 'project', u.id, pt.id, public.can_access_patient(u.id, pt.id)
  FROM auth.users u CROSS JOIN public.patients pt;

  SELECT count(*) FILTER (WHERE granted),
         md5(string_agg(user_id::text||'~'||patient_id::text||'~'||granted::text, '|' ORDER BY user_id, patient_id))
    INTO pre_g, pre_sum
  FROM public.access_parity_snapshots WHERE label = 'pre_fallback_delete';

  SELECT count(*) FILTER (WHERE granted),
         md5(string_agg(user_id::text||'~'||patient_id::text||'~'||granted::text, '|' ORDER BY user_id, patient_id))
    INTO post_g, post_sum
  FROM public.access_parity_snapshots WHERE label = 'post_fallback_delete';

  IF pre_sum IS DISTINCT FROM post_sum THEN
    RAISE EXCEPTION 'Access parity changed after removing name fallback (before granted=%, after granted=%)', pre_g, post_g;
  END IF;

  RAISE NOTICE 'Parity identical: granted=% checksum=%', post_g, post_sum;
END
$mig$;