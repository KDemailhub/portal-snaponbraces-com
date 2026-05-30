
CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  p_id uuid; rev timestamptz; exp timestamptz; pin_hash text;
  allow_self_book boolean; sections jsonb; clean_pin text; result jsonb;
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

  SELECT jsonb_build_object(
    'patient', jsonb_build_object('id', p.id, 'name', p.patient_name),
    'allow_self_booking', COALESCE(allow_self_book, false),
    'companion_sections', COALESCE(sections, '{"messaging":true,"photos":true,"aligner":true,"appointments":true,"records":false,"plans":true}'::jsonb),
    'branding', (
      SELECT jsonb_build_object(
        'logo_url', b.logo_url, 'watermark_text', b.watermark_text,
        'watermark_opacity', b.watermark_opacity, 'watermark_position', b.watermark_position,
        'allow_companion_download', b.allow_companion_download
      )
      FROM public.branding_settings b WHERE b.scope = 'global' LIMIT 1
    ),
    'next_appointment', (
      SELECT jsonb_build_object(
        'id', a.id, 'appointment_date', a.appointment_date, 'start_time', a.start_time,
        'duration_minutes', a.duration_minutes,
        'start_at', (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz,
        'kind', COALESCE(a.type,'appointment'), 'location', a.room, 'status', a.status,
        'provider_name', a.provider_name,
        'has_pending_change', EXISTS (
          SELECT 1 FROM public.appointment_change_requests cr
          WHERE cr.appointment_id = a.id AND cr.status IN ('pending','counter_proposed','accepted_by_requester')
        ),
        'pending_change', (
          SELECT jsonb_build_object(
            'id', cr.id, 'request_type', cr.request_type, 'status', cr.status,
            'proposed_start', cr.proposed_start, 'counter_start', cr.counter_start,
            'decision_note', cr.decision_note
          )
          FROM public.appointment_change_requests cr
          WHERE cr.appointment_id = a.id AND cr.status IN ('pending','counter_proposed','accepted_by_requester')
          ORDER BY cr.created_at DESC LIMIT 1
        )
      )
      FROM public.appointments a
      WHERE a.patient_id = p.id
        AND COALESCE(a.is_deleted, false) = false
        AND a.status IN ('scheduled','confirmed','pending_confirmation','checked_in')
        AND (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz >= now()
      ORDER BY (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz ASC LIMIT 1
    ),
    'upcoming_appointments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id,
        'appointment_date', a.appointment_date,
        'start_time', a.start_time,
        'start_at', (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz,
        'duration_minutes', a.duration_minutes,
        'kind', COALESCE(a.type,'appointment'),
        'location', a.room, 'status', a.status,
        'provider_name', a.provider_name,
        'has_pending_change', EXISTS (
          SELECT 1 FROM public.appointment_change_requests cr
          WHERE cr.appointment_id = a.id AND cr.status IN ('pending','counter_proposed','accepted_by_requester')
        ),
        'pending_change', (
          SELECT jsonb_build_object(
            'id', cr.id, 'request_type', cr.request_type, 'status', cr.status,
            'proposed_start', cr.proposed_start, 'counter_start', cr.counter_start,
            'decision_note', cr.decision_note
          )
          FROM public.appointment_change_requests cr
          WHERE cr.appointment_id = a.id AND cr.status IN ('pending','counter_proposed','accepted_by_requester')
          ORDER BY cr.created_at DESC LIMIT 1
        )
      ) ORDER BY a.appointment_date ASC, a.start_time ASC NULLS LAST)
      FROM public.appointments a
      WHERE a.patient_id = p.id
        AND COALESCE(a.is_deleted, false) = false
        AND a.status IN ('scheduled','confirmed','pending_confirmation','checked_in')
        AND (
          (a.appointment_date + COALESCE(a.start_time, '00:00'::time)) >= now()
          OR EXISTS (
            SELECT 1 FROM public.appointment_change_requests cr2
            WHERE cr2.appointment_id = a.id
              AND cr2.status IN ('pending','counter_proposed','accepted_by_requester')
          )
        )
      LIMIT 5
    ), '[]'::jsonb),
    'pending_change_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', cr.id, 'appointment_id', cr.appointment_id,
        'request_type', cr.request_type, 'status', cr.status,
        'proposed_start', cr.proposed_start, 'counter_start', cr.counter_start,
        'reason', cr.reason, 'created_at', cr.created_at
      ) ORDER BY cr.created_at DESC)
      FROM public.appointment_change_requests cr
      JOIN public.appointments a ON a.id = cr.appointment_id
      WHERE a.patient_id = p.id
        AND cr.status IN ('pending','counter_proposed')
        AND cr.requester_kind = 'patient_companion'
    ), '[]'::jsonb),
    'current_phase', (
      SELECT jsonb_build_object('name', ph.phase_name, 'status', ph.status)
      FROM public.phases ph
      WHERE ph.patient_id = p.id AND COALESCE(ph.is_deleted, false) = false
      ORDER BY CASE WHEN ph.status = 'active' THEN 0 ELSE 1 END, ph.phase_order ASC NULLS LAST, ph.created_at DESC
      LIMIT 1
    ),
    'aligners', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', a.id, 'arch', a.arch, 'status', a.status,
          'current_aligner_number', a.current_aligner_number,
          'total_aligners', a.total_aligners,
          'days_per_aligner', a.days_per_aligner,
          'start_date', a.start_date,
          'next_pending_aligner_number', LEAST(a.current_aligner_number + 1, a.total_aligners),
          'previous_aligner_number', GREATEST(a.current_aligner_number - 1, 1),
          'last_change_at', (SELECT MAX(c.confirmed_at) FROM public.aligner_changes c WHERE c.treatment_id = a.id),
          'next_change_at', (
            SELECT c.due_date::timestamptz FROM public.aligner_changes c
            WHERE c.treatment_id = a.id AND c.aligner_number = a.current_aligner_number LIMIT 1
          ),
          'schedule', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'aligner_number', c.aligner_number,
              'due_date', c.due_date,
              'confirmed_at', c.confirmed_at,
              'confirmed_via', c.confirmed_via,
              'notes', c.notes
            ) ORDER BY c.aligner_number)
            FROM public.aligner_changes c WHERE c.treatment_id = a.id
          ), '[]'::jsonb)
        ) ORDER BY a.arch
      )
      FROM public.aligner_treatments a
      WHERE a.patient_id = p.id AND a.status = 'active'
    ), '[]'::jsonb),
    'aligner', (
      SELECT jsonb_build_object(
        'id', a.id, 'arch', a.arch, 'status', a.status,
        'current_aligner_number', a.current_aligner_number,
        'total_aligners', a.total_aligners,
        'days_per_aligner', a.days_per_aligner,
        'next_pending_aligner_number', LEAST(a.current_aligner_number + 1, a.total_aligners),
        'previous_aligner_number', GREATEST(a.current_aligner_number - 1, 1),
        'last_change_at', (SELECT MAX(c.confirmed_at) FROM public.aligner_changes c WHERE c.treatment_id = a.id),
        'next_change_at', (
          SELECT c.due_date::timestamptz FROM public.aligner_changes c
          WHERE c.treatment_id = a.id AND c.aligner_number = a.current_aligner_number LIMIT 1
        )
      )
      FROM public.aligner_treatments a
      WHERE a.patient_id = p.id AND a.status = 'active'
      ORDER BY a.created_at DESC LIMIT 1
    ),
    'aligner_photos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ap.id, 'url', ap.file_url, 'stage_no', ap.stage_no,
        'arch', ap.arch, 'source', ap.source, 'created_at', ap.created_at
      ) ORDER BY ap.created_at DESC)
      FROM public.aligner_progress_photos ap
      WHERE ap.patient_id = p.id LIMIT 24
    ), '[]'::jsonb),
    'photos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', x.id, 'url', x.file_url, 'note', x.original_name, 'created_at', x.created_at
      ) ORDER BY x.created_at DESC)
      FROM (
        SELECT id, file_url, original_name, created_at
        FROM public.assets
        WHERE case_id = p.id
          AND COALESCE(is_deleted, false) = false
          AND (file_type = 'image' OR 'progress' = ANY(COALESCE(tags, ARRAY[]::text[])))
        ORDER BY created_at DESC LIMIT 12
      ) x
    ), '[]'::jsonb),
    'records', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title, 'description', r.description,
        'url', r.file_url, 'shared_at', r.shared_at,
        'kind', r.kind, 'mime_type', r.mime_type
      ) ORDER BY r.shared_at DESC NULLS LAST)
      FROM public.patient_companion_records r
      WHERE r.patient_id = p.id AND r.revoked_at IS NULL
      LIMIT 24
    ), '[]'::jsonb),
    'journey', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', j.id, 'kind', j.kind,
        'current_stage', j.current_stage, 'status', j.status, 'started_at', j.started_at
      ) ORDER BY j.started_at DESC NULLS LAST)
      FROM public.journeys j WHERE j.patient_id = p.id
    ), '[]'::jsonb)
  ) INTO result
  FROM public.patients p WHERE p.id = p_id;
  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_patient_portal(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid, text) TO anon, authenticated;
