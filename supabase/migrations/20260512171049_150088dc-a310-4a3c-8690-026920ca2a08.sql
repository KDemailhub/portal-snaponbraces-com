CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
    IF public.hash_portal_pin(p_id, _pin) <> pin_hash THEN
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
        WHERE patient_id = p.id
          AND COALESCE(is_deleted, false) = false
          AND (mime_type LIKE 'image/%' OR file_type = 'image')
        ORDER BY created_at DESC
        LIMIT 12
      ) x
    ), '[]'::jsonb)
  ) INTO result
  FROM public.patients p WHERE p.id = p_id;

  RETURN result;
END;
$function$;