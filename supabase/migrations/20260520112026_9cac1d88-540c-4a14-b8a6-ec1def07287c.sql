
-- 1. Hot-fix get_patient_portal (records ORDER BY + hide revoked)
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
        AND a.status IN ('scheduled','confirmed','pending_confirmation')
        AND (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz >= now()
      ORDER BY (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz ASC LIMIT 1
    ),
    'upcoming_appointments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id,
        'start_at', (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz,
        'duration_minutes', a.duration_minutes,
        'kind', COALESCE(a.type,'appointment'), 'location', a.room, 'status', a.status
      ) ORDER BY (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz ASC)
      FROM public.appointments a
      WHERE a.patient_id = p.id
        AND a.status IN ('scheduled','confirmed','pending_confirmation')
        AND (a.appointment_date + COALESCE(a.start_time, '00:00'::time))::timestamptz >= now()
      LIMIT 10
    ), '[]'::jsonb),
    'active_aligner', (
      SELECT jsonb_build_object(
        'id', a.id, 'current_stage', a.current_stage, 'total_stages', a.total_stages,
        'status', a.status, 'started_at', a.started_at,
        'next_change_at', a.next_change_at, 'last_confirmed_at', a.last_confirmed_at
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
        'url', r.file_url, 'shared_at', r.shared_at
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

GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid, text) TO anon, authenticated;

-- 2. Allow new section_type tooth_chart while preserving existing values
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = rel.relnamespace
    WHERE ns.nspname='public' AND rel.relname='plan_sections'
      AND con.contype='c'
      AND pg_get_constraintdef(con.oid) ILIKE '%section_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.plan_sections DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.plan_sections
  ADD CONSTRAINT plan_sections_section_type_check
  CHECK (section_type IN (
    'text','heading','image','file','table','checklist','tooth_chart','timeline',
    'aligner','quote','divider','movement','ipr','audio','video',
    'cephalometric','model_analysis','feasibility'
  ));

-- 3. Per-service attachments for case submissions (case_requests)
CREATE TABLE IF NOT EXISTS public.case_service_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_request_id uuid NOT NULL REFERENCES public.case_requests(id) ON DELETE CASCADE,
  service_index integer NOT NULL DEFAULT 0,
  storage_path text NOT NULL,
  file_url text,
  file_name text,
  file_type text,
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csa_case ON public.case_service_attachments (case_request_id, service_index);

ALTER TABLE public.case_service_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "csa read"  ON public.case_service_attachments;
DROP POLICY IF EXISTS "csa write" ON public.case_service_attachments;

CREATE POLICY "csa read" ON public.case_service_attachments
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.case_requests c
    WHERE c.id = case_service_attachments.case_request_id
      AND (c.user_id = auth.uid()
           OR (c.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), c.patient_id))
           OR public.has_role(auth.uid(), 'admin'))
  ));

CREATE POLICY "csa write" ON public.case_service_attachments
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.case_requests c
    WHERE c.id = case_service_attachments.case_request_id
      AND (c.user_id = auth.uid()
           OR (c.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), c.patient_id))
           OR public.has_role(auth.uid(), 'admin'))
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.case_requests c
    WHERE c.id = case_service_attachments.case_request_id
      AND (c.user_id = auth.uid()
           OR (c.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), c.patient_id))
           OR public.has_role(auth.uid(), 'admin'))
  ));

DO $$
BEGIN
  BEGIN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.case_service_attachments';
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
