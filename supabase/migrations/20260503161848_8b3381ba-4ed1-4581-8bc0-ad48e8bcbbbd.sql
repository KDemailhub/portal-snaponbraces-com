-- Patient portal mini-app: include active aligner countdown + recent progress photos.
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
  INTO p FROM public.patients WHERE share_token = _token LIMIT 1;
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

-- Avoid broad public listing of patient portal photo storage while keeping direct object reads working.
DROP POLICY IF EXISTS "ppp_public_read" ON storage.objects;
CREATE POLICY "ppp_public_direct_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'patient-portal-photos' AND name <> '');

-- Realtime publication audit: ensure operational tables used by dashboards and notifications are published.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'patients','case_requests','treatment_plans','phases','invoices','appointments','messages','notifications',
    'assets','patient_portal_actions','signed_consents','production_jobs','dispatch_records','quick_captures','quick_capture_attachments',
    'entity_links','journeys','journey_steps','device_lots','vendor_orders','case_request_items'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = t) THEN
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END;
    END IF;
  END LOOP;
END $$;