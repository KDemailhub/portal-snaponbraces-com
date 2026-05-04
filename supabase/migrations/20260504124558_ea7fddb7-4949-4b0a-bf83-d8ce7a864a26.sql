-- Fix uuid/text mismatch: patients.share_token is TEXT but the RPC parameter is UUID,
-- which caused 42883 "operator does not exist: text = uuid" for every anon call to the
-- patient portal mini-app. Cast the parameter to text in the WHERE clause.

CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p record; result jsonb;
BEGIN
  SELECT id, patient_name, share_token_expires_at, share_token_revoked_at
  INTO p FROM public.patients WHERE share_token = _token::text LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF p.share_token_revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF p.share_token_expires_at IS NOT NULL AND p.share_token_expires_at < now() THEN
    RETURN jsonb_build_object('error','expired');
  END IF;

  SELECT jsonb_build_object(
    'patient', jsonb_build_object('id', p.id, 'name', p.patient_name),
    'next_appointment', (
      SELECT jsonb_build_object('start_at', start_at, 'kind', kind, 'location', location)
      FROM public.appointments
      WHERE patient_id = p.id AND start_at >= now() AND status NOT IN ('cancelled','no_show')
      ORDER BY start_at ASC LIMIT 1
    ),
    'current_phase', (
      SELECT jsonb_build_object('name', name, 'status', status)
      FROM public.phases
      WHERE patient_id = p.id AND status = 'active'
      ORDER BY started_at DESC NULLS LAST LIMIT 1
    ),
    'aligner', (
      SELECT jsonb_build_object(
        'id', a.id,
        'arch', a.arch,
        'status', a.status,
        'current_aligner_number', a.current_aligner_number,
        'total_aligners', a.total_aligners,
        'days_per_aligner', a.days_per_aligner,
        'start_date', a.start_date,
        'next_change_at', (a.start_date::date + ((greatest(coalesce(a.current_aligner_number, 1), 1) * greatest(coalesce(a.days_per_aligner, 7), 1))::int))::timestamptz
      )
      FROM public.aligner_treatments a
      WHERE a.patient_id = p.id AND a.status = 'active'
      ORDER BY a.created_at DESC LIMIT 1
    ),
    'photos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'url', a.payload->>'photo_url',
        'note', a.payload->>'note',
        'created_at', a.created_at
      ) ORDER BY a.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT id, payload, created_at
        FROM public.patient_portal_actions
        WHERE patient_id = p.id AND action_type = 'progress_photo'
        ORDER BY created_at DESC
        LIMIT 12
      ) a
    ),
    'journey', (
      SELECT jsonb_agg(jsonb_build_object(
        'id', j.id, 'kind', j.kind, 'current_stage', j.current_stage, 'status', j.status, 'started_at', j.started_at
      ) ORDER BY j.started_at DESC)
      FROM public.journeys j WHERE j.patient_id = p.id
    )
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_patient_portal(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_patient_portal_action(
  _token uuid, _action_type text, _payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p_id uuid; rev timestamptz; exp timestamptz; new_id uuid;
BEGIN
  IF _action_type NOT IN ('appointment_request','progress_photo','message') THEN
    RETURN jsonb_build_object('error','invalid_action');
  END IF;
  SELECT id, share_token_revoked_at, share_token_expires_at
  INTO p_id, rev, exp FROM public.patients WHERE share_token = _token::text LIMIT 1;
  IF p_id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF rev IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF exp IS NOT NULL AND exp < now() THEN RETURN jsonb_build_object('error','expired'); END IF;

  INSERT INTO public.patient_portal_actions(patient_id, action_type, payload)
  VALUES (p_id, _action_type, COALESCE(_payload, '{}'::jsonb))
  RETURNING id INTO new_id;

  RETURN jsonb_build_object('ok', true, 'id', new_id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_patient_portal_action(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_patient_portal_action(uuid, text, jsonb) TO anon, authenticated;