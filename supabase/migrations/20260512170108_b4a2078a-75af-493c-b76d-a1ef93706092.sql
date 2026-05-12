-- 1. Expand allowed action types
ALTER TABLE public.patient_portal_actions
  DROP CONSTRAINT IF EXISTS patient_portal_actions_action_type_check;
ALTER TABLE public.patient_portal_actions
  ADD CONSTRAINT patient_portal_actions_action_type_check
  CHECK (action_type = ANY (ARRAY[
    'appointment_request','progress_photo','message',
    'aligner_change_confirmed','aligner_backtrack','aligner_concern'
  ]));

-- 2. Helper: resolve care-team user_ids for a patient
CREATE OR REPLACE FUNCTION public._portal_care_team(_patient_id uuid)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT ARRAY(
    SELECT DISTINCT u FROM (
      SELECT primary_user_id   AS u FROM public.patients   WHERE id = _patient_id
      UNION ALL
      SELECT secondary_user_id        FROM public.patients WHERE id = _patient_id
      UNION ALL
      SELECT user_id                  FROM public.patients WHERE id = _patient_id
      UNION ALL
      SELECT primary_doctor_id        FROM public.aligner_treatments
        WHERE patient_id = _patient_id AND status = 'active'
      UNION ALL
      SELECT assigned_designer_id     FROM public.aligner_treatments
        WHERE patient_id = _patient_id AND status = 'active'
      UNION ALL
      SELECT (jsonb_array_elements_text(secondary_user_ids))::uuid
        FROM public.aligner_treatments
        WHERE patient_id = _patient_id AND status = 'active'
    ) s WHERE u IS NOT NULL
  );
$$;
REVOKE ALL ON FUNCTION public._portal_care_team(uuid) FROM PUBLIC;

-- 3. Rewrite submit_patient_portal_action
CREATE OR REPLACE FUNCTION public.submit_patient_portal_action(
  _token uuid, _action_type text, _payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p_id uuid; rev timestamptz; exp timestamptz; new_id uuid;
  p_name text; p_user uuid;
  team uuid[]; uid uuid;
  treat record; new_num int; back_num int; due date;
  link_path text; title text; body text; severity text := 'info';
  photo_url text; photo_note text;
  msg_text text;
BEGIN
  IF _action_type NOT IN (
    'appointment_request','progress_photo','message',
    'aligner_change_confirmed','aligner_backtrack','aligner_concern'
  ) THEN
    RETURN jsonb_build_object('error','invalid_action');
  END IF;

  SELECT id, share_token_revoked_at, share_token_expires_at, patient_name, user_id
    INTO p_id, rev, exp, p_name, p_user
  FROM public.patients WHERE share_token = _token::text LIMIT 1;
  IF p_id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF rev IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF exp IS NOT NULL AND exp < now() THEN RETURN jsonb_build_object('error','expired'); END IF;

  -- audit row
  INSERT INTO public.patient_portal_actions(patient_id, action_type, payload)
  VALUES (p_id, _action_type, COALESCE(_payload, '{}'::jsonb))
  RETURNING id INTO new_id;

  team     := public._portal_care_team(p_id);
  link_path := '/patient/' || p_id::text;

  IF _action_type = 'appointment_request' THEN
    title := COALESCE(p_name,'Patient') || ' requested an appointment';
    body  := COALESCE(NULLIF(_payload->>'note',''),
              CASE WHEN _payload ? 'preferred_date'
                   THEN 'Preferred: ' || (_payload->>'preferred_date')
                   ELSE 'No preferred date provided.' END);
    severity := 'info';

  ELSIF _action_type = 'message' THEN
    msg_text := COALESCE(_payload->>'text','');
    title := 'New message from ' || COALESCE(p_name,'patient');
    body  := left(msg_text, 240);
    severity := 'info';
    -- mirror into communications when the patient has an auth user
    IF p_user IS NOT NULL AND length(msg_text) > 0 THEN
      INSERT INTO public.communications(case_id, sender_id, sender_name, content, message,
                                        type, related_type, related_id, recipient_ids, subject)
      VALUES (p_id, p_user, COALESCE(p_name,'Patient'), msg_text, msg_text,
              'external', 'patient_portal', new_id::text,
              to_jsonb(COALESCE(team, ARRAY[]::uuid[])),
              'Message from ' || COALESCE(p_name,'patient'));
    END IF;

  ELSIF _action_type = 'progress_photo' THEN
    photo_url  := _payload->>'photo_url';
    photo_note := COALESCE(_payload->>'note','');
    title := COALESCE(p_name,'Patient') || ' uploaded a progress photo';
    body  := COALESCE(NULLIF(photo_note,''), 'Tap to review the photo.');
    severity := 'info';
    IF photo_url IS NOT NULL THEN
      INSERT INTO public.assets(case_id, file_url, file_type, category, original_name,
                                related_id, tags, display_id)
      VALUES (p_id, photo_url, 'image', 'Progress Photo',
              COALESCE(_payload->>'original_name','progress.jpg'),
              new_id::text,
              ARRAY['patient-upload','progress','companion-link'],
              NULL);
    END IF;

  ELSIF _action_type IN ('aligner_change_confirmed','aligner_backtrack','aligner_concern') THEN
    SELECT * INTO treat FROM public.aligner_treatments
      WHERE patient_id = p_id AND status = 'active'
      ORDER BY created_at DESC LIMIT 1;
    IF treat.id IS NULL THEN
      RETURN jsonb_build_object('error','no_active_treatment');
    END IF;
    -- merge treatment care team
    team := ARRAY(SELECT DISTINCT x FROM unnest(team || ARRAY[treat.primary_doctor_id, treat.assigned_designer_id]) x WHERE x IS NOT NULL);

    IF _action_type = 'aligner_change_confirmed' THEN
      new_num := LEAST(treat.current_aligner_number + 1, treat.total_aligners);
      due := (treat.start_date + (new_num * treat.days_per_aligner));
      -- mark current as confirmed (idempotent)
      UPDATE public.aligner_changes
        SET confirmed_at = COALESCE(confirmed_at, now()),
            confirmed_via = COALESCE(confirmed_via,'portal'),
            notes = COALESCE(NULLIF(_payload->>'note',''), notes)
        WHERE treatment_id = treat.id AND aligner_number = treat.current_aligner_number;
      -- queue next stage (idempotent)
      INSERT INTO public.aligner_changes(treatment_id, aligner_number, due_date)
        VALUES (treat.id, new_num, due)
        ON CONFLICT (treatment_id, aligner_number) DO NOTHING;
      -- advance counter (only if not already advanced)
      UPDATE public.aligner_treatments
        SET current_aligner_number = new_num, updated_at = now()
        WHERE id = treat.id AND current_aligner_number < new_num;
      title := COALESCE(p_name,'Patient') || ' switched to aligner #' || new_num;
      body  := COALESCE(NULLIF(_payload->>'note',''), treat.arch || ' arch · via companion link');
      severity := 'info';

    ELSIF _action_type = 'aligner_backtrack' THEN
      back_num := GREATEST(treat.current_aligner_number - 1, 1);
      INSERT INTO public.aligner_changes(treatment_id, aligner_number, due_date,
                                         confirmed_at, confirmed_via, notes)
        VALUES (treat.id, back_num,
                (treat.start_date + (back_num * treat.days_per_aligner)),
                now(), 'portal',
                COALESCE(NULLIF(_payload->>'note',''),'Patient back-tracked from companion link'))
        ON CONFLICT (treatment_id, aligner_number) DO UPDATE
          SET confirmed_at = EXCLUDED.confirmed_at,
              confirmed_via = EXCLUDED.confirmed_via,
              notes = EXCLUDED.notes;
      UPDATE public.aligner_treatments
        SET current_aligner_number = back_num, updated_at = now()
        WHERE id = treat.id;
      title := COALESCE(p_name,'Patient') || ' went back to aligner #' || back_num;
      body  := COALESCE(NULLIF(_payload->>'note',''), 'Reason not provided · ' || treat.arch || ' arch');
      severity := 'warning';

    ELSE -- aligner_concern
      title := COALESCE(p_name,'Patient') || ' reported an aligner problem';
      body  := COALESCE(NULLIF(_payload->>'note',''), 'No detail provided.');
      severity := 'warning';
    END IF;
  END IF;

  -- notifications fan-out
  IF team IS NOT NULL AND array_length(team,1) > 0 THEN
    FOREACH uid IN ARRAY team LOOP
      INSERT INTO public.notifications(user_id, title, body, link)
      VALUES (uid, title, body, link_path);
    END LOOP;
  END IF;

  -- inbox alert (single row, scoped by role)
  INSERT INTO public.agent_alerts(alert_type, severity, summary, ref_table, ref_id, role_scope, status)
  VALUES ('patient_portal_action', severity, title,
          'patient_portal_actions', new_id::text,
          CASE WHEN _action_type LIKE 'aligner_%' THEN 'clinical' ELSE 'coordinator' END,
          'open');

  RETURN jsonb_build_object('ok', true, 'id', new_id);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_patient_portal_action(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_patient_portal_action(uuid, text, jsonb) TO anon, authenticated;

-- 4. Extend get_patient_portal aligner block
CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE p_id uuid; rev timestamptz; exp timestamptz; pin_hash text; result jsonb;
BEGIN
  SELECT id, share_token_revoked_at, share_token_expires_at, share_token_pin_hash
    INTO p_id, rev, exp, pin_hash
  FROM public.patients WHERE share_token = _token::text LIMIT 1;
  IF p_id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF rev IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF exp IS NOT NULL AND exp < now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN
      RETURN jsonb_build_object('error','pin_required');
    END IF;
    IF encode(digest(_pin, 'sha256'),'hex') <> pin_hash THEN
      RETURN jsonb_build_object('error','bad_pin');
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'patient', jsonb_build_object('id', p.id, 'name', p.patient_name),
    'next_appointment', (
      SELECT jsonb_build_object(
        'start_at', (a.appointment_date + a.start_time)::timestamptz,
        'kind', COALESCE(a.type,'appointment'),
        'location', a.room)
      FROM public.appointments a
      WHERE a.patient_id = p.id AND a.is_deleted = false
        AND (a.appointment_date + a.start_time) >= now()
        AND a.status IN ('scheduled','confirmed','pending_confirmation')
      ORDER BY a.appointment_date, a.start_time LIMIT 1
    ),
    'current_phase', NULL,
    'aligner', (
      SELECT jsonb_build_object(
        'arch', a.arch, 'status', a.status,
        'current_aligner_number', a.current_aligner_number,
        'total_aligners', a.total_aligners,
        'days_per_aligner', a.days_per_aligner,
        'next_pending_aligner_number', LEAST(a.current_aligner_number + 1, a.total_aligners),
        'previous_aligner_number', GREATEST(a.current_aligner_number - 1, 1),
        'last_change_at', (
          SELECT MAX(c.confirmed_at) FROM public.aligner_changes c WHERE c.treatment_id = a.id
        ),
        'next_change_at', (a.start_date::date + ((greatest(coalesce(a.current_aligner_number, 1), 1) * greatest(coalesce(a.days_per_aligner, 7), 1))::int))::timestamptz)
      FROM public.aligner_treatments a
      WHERE a.patient_id = p.id AND a.status = 'active'
      ORDER BY a.created_at DESC LIMIT 1
    ),
    'photos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'url', x.file_url,
        'note', x.original_name, 'created_at', x.created_at) ORDER BY x.created_at DESC)
      FROM (
        SELECT id, file_url, original_name, created_at
          FROM public.assets
          WHERE case_id = p.id AND is_deleted = false
            AND (file_type = 'image' OR 'progress' = ANY(tags))
          ORDER BY created_at DESC LIMIT 12
      ) x
    ), '[]'::jsonb),
    'journey', (
      SELECT jsonb_agg(jsonb_build_object('id', j.id, 'kind', j.kind,
        'current_stage', j.current_stage, 'status', j.status,
        'started_at', j.started_at) ORDER BY j.started_at DESC)
      FROM public.journeys j WHERE j.patient_id = p.id
    )
  ) INTO result
  FROM public.patients p WHERE p.id = p_id;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_patient_portal(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid, text) TO anon, authenticated;