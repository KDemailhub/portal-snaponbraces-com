
CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  p_id uuid; rev timestamptz; exp timestamptz; pin_hash text;
  allow_self_book boolean; sections jsonb; clean_pin text;
  result jsonb; next_appt jsonb; upcoming jsonb; past jsonb; pending_cr jsonb;
BEGIN
  SELECT id, share_token_revoked_at, share_token_expires_at, share_token_pin_hash,
         share_token_allow_self_booking, companion_sections
    INTO p_id, rev, exp, pin_hash, allow_self_book, sections
  FROM public.patients WHERE share_token = _token::text LIMIT 1;

  IF p_id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF rev IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF exp IS NOT NULL AND exp < now() THEN RETURN jsonb_build_object('error','expired'); END IF;

  IF pin_hash IS NOT NULL THEN
    clean_pin := trim(COALESCE(_pin, ''));
    IF clean_pin = '' THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF NOT (
      public.hash_portal_pin(p_id, clean_pin) = pin_hash
      OR public.hash_portal_pin(p_id, COALESCE(_pin, '')) = pin_hash
      OR encode(extensions.digest(clean_pin, 'sha256'), 'hex') = pin_hash
      OR clean_pin = pin_hash
    ) THEN RETURN jsonb_build_object('error','bad_pin'); END IF;
  END IF;

  -- Next appointment (soonest future, not cancelled/rejected)
  SELECT to_jsonb(a) INTO next_appt
  FROM (
    SELECT id, appointment_date, start_time, duration_minutes, type, status,
           provider_name, room, notes
    FROM public.appointments
    WHERE patient_id = p_id
      AND COALESCE(is_deleted, false) = false
      AND status NOT IN ('cancelled', 'rejected', 'no_show', 'completed')
      AND (appointment_date > CURRENT_DATE
           OR (appointment_date = CURRENT_DATE AND start_time >= LOCALTIME))
    ORDER BY appointment_date ASC, start_time ASC
    LIMIT 1
  ) a;

  -- Upcoming list (next 5)
  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.appointment_date, a.start_time), '[]'::jsonb)
    INTO upcoming
  FROM (
    SELECT id, appointment_date, start_time, duration_minutes, type, status,
           provider_name, room, notes
    FROM public.appointments
    WHERE patient_id = p_id
      AND COALESCE(is_deleted, false) = false
      AND status NOT IN ('cancelled', 'rejected', 'no_show')
      AND appointment_date >= CURRENT_DATE
    ORDER BY appointment_date ASC, start_time ASC
    LIMIT 5
  ) a;

  -- Past list (last 5)
  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.appointment_date DESC, a.start_time DESC), '[]'::jsonb)
    INTO past
  FROM (
    SELECT id, appointment_date, start_time, duration_minutes, type, status,
           provider_name, room, notes
    FROM public.appointments
    WHERE patient_id = p_id
      AND COALESCE(is_deleted, false) = false
      AND appointment_date < CURRENT_DATE
    ORDER BY appointment_date DESC, start_time DESC
    LIMIT 5
  ) a;

  -- Patient-submitted change requests still awaiting clinic action
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', cr.id,
      'appointment_id', cr.appointment_id,
      'request_type', cr.request_type,
      'proposed_start', cr.proposed_start,
      'proposed_end', cr.proposed_end,
      'counter_start', cr.counter_start,
      'counter_end', cr.counter_end,
      'reason', cr.reason,
      'status', cr.status,
      'created_at', cr.created_at
    ) ORDER BY cr.created_at DESC), '[]'::jsonb)
    INTO pending_cr
  FROM public.appointment_change_requests cr
  JOIN public.appointments a ON a.id = cr.appointment_id
  WHERE a.patient_id = p_id
    AND cr.status IN ('pending', 'counter_proposed')
    AND cr.requester_kind = 'patient_companion';

  SELECT jsonb_build_object(
    'patient', jsonb_build_object('id', p.id, 'name', p.patient_name),
    'allow_self_booking', COALESCE(allow_self_book, false),
    'companion_sections', COALESCE(sections, '{"messaging":true,"photos":true,"aligner":true,"appointments":true,"records":false,"plans":true}'::jsonb),
    'next_appointment', next_appt,
    'upcoming_appointments', upcoming,
    'past_appointments', past,
    'pending_change_requests', pending_cr,
    'branding', (
      SELECT jsonb_build_object(
        'logo_url', b.logo_url, 'watermark_text', b.watermark_text,
        'watermark_opacity', b.watermark_opacity, 'watermark_position', b.watermark_position,
        'allow_companion_download', b.allow_companion_download
      )
      FROM public.branding_settings b WHERE b.scope = 'global' LIMIT 1
    ),
    'records', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title, 'description', r.description,
        'url', r.file_url, 'shared_at', r.shared_at,
        'kind', r.kind, 'mime_type', r.mime_type
      ) ORDER BY r.shared_at DESC NULLS LAST)
      FROM public.patient_companion_records r
      WHERE r.patient_id = p.id AND r.revoked_at IS NULL
      LIMIT 24
    ), '[]'::jsonb)
  ) INTO result FROM public.patients p WHERE p.id = p_id;

  -- Merge with existing portal payload (plans, aligner, photos, etc.).
  -- Our self-built keys (next_appointment, upcoming_appointments, etc.) take
  -- precedence because they sit on the right-hand side of ||.
  RETURN public.patient_portal_summary(p_id) || result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_patient_portal(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid, text) TO anon, authenticated;
