ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS share_token_pin_hash text,
  ADD COLUMN IF NOT EXISTS share_token_pin_set_at timestamptz;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.hash_portal_pin(_patient_id uuid, _pin text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions
AS $$
  SELECT encode(extensions.digest(convert_to(_patient_id::text || ':' || _pin, 'UTF8'), 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.set_patient_portal_pin(_patient_id uuid, _pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_access_patient(_patient_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _pin IS NULL OR length(trim(_pin)) = 0 THEN
    UPDATE public.patients
       SET share_token_pin_hash = NULL, share_token_pin_set_at = NULL
     WHERE id = _patient_id;
  ELSIF length(_pin) < 4 OR length(_pin) > 12 THEN
    RAISE EXCEPTION 'pin must be 4-12 chars';
  ELSE
    UPDATE public.patients
       SET share_token_pin_hash = public.hash_portal_pin(_patient_id, _pin),
           share_token_pin_set_at = now()
     WHERE id = _patient_id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_patient_portal_pin(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_patient_portal_pin(uuid, text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_patient_portal(uuid);

CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p record; result jsonb;
BEGIN
  SELECT id, patient_name, share_token_expires_at, share_token_revoked_at, share_token_pin_hash
  INTO p FROM public.patients WHERE share_token = _token::text LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF p.share_token_revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF p.share_token_expires_at IS NOT NULL AND p.share_token_expires_at < now() THEN
    RETURN jsonb_build_object('error','expired');
  END IF;
  IF p.share_token_pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN
      RETURN jsonb_build_object('error','pin_required');
    END IF;
    IF public.hash_portal_pin(p.id, _pin) <> p.share_token_pin_hash THEN
      RETURN jsonb_build_object('error','bad_pin');
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'patient', jsonb_build_object('id', p.id, 'name', p.patient_name),
    'next_appointment', (
      SELECT jsonb_build_object(
        'start_at', (appointment_date::text || ' ' || coalesce(start_time::text, '00:00'))::timestamptz,
        'kind', type, 'location', room)
      FROM public.appointments
      WHERE patient_id = p.id AND coalesce(is_deleted, false) = false
        AND (appointment_date::text || ' ' || coalesce(start_time::text, '00:00'))::timestamptz >= now()
        AND status NOT IN ('cancelled','no_show')
      ORDER BY appointment_date ASC, start_time ASC NULLS LAST LIMIT 1),
    'current_phase', (
      SELECT jsonb_build_object('name', phase_name, 'status', status)
      FROM public.phases
      WHERE patient_id = p.id AND status = 'active' AND coalesce(is_deleted, false) = false
      ORDER BY phase_order ASC NULLS LAST LIMIT 1),
    'aligner', (
      SELECT jsonb_build_object('id', a.id, 'arch', a.arch, 'status', a.status,
        'current_aligner_number', a.current_aligner_number,
        'total_aligners', a.total_aligners, 'days_per_aligner', a.days_per_aligner,
        'start_date', a.start_date,
        'next_change_at', (a.start_date::date + ((greatest(coalesce(a.current_aligner_number, 1), 1) * greatest(coalesce(a.days_per_aligner, 7), 1))::int))::timestamptz)
      FROM public.aligner_treatments a
      WHERE a.patient_id = p.id AND a.status = 'active'
      ORDER BY a.created_at DESC LIMIT 1),
    'photos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'url', a.payload->>'photo_url',
        'note', a.payload->>'note', 'created_at', a.created_at
      ) ORDER BY a.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT id, payload, created_at FROM public.patient_portal_actions
        WHERE patient_id = p.id AND action_type = 'progress_photo'
        ORDER BY created_at DESC LIMIT 12
      ) a),
    'journey', (
      SELECT jsonb_agg(jsonb_build_object(
        'id', j.id, 'kind', j.kind, 'current_stage', j.current_stage,
        'status', j.status, 'started_at', j.started_at
      ) ORDER BY j.started_at DESC NULLS LAST)
      FROM public.journeys j WHERE j.patient_id = p.id)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_patient_portal(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid, text) TO anon, authenticated;