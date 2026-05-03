
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS share_token uuid UNIQUE DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS share_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS share_token_revoked_at timestamptz;

CREATE INDEX IF NOT EXISTS patients_share_token_idx ON public.patients(share_token) WHERE share_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.patient_portal_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  action_type text NOT NULL CHECK (action_type IN ('appointment_request','progress_photo','message')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','seen','actioned','dismissed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS patient_portal_actions_patient_idx ON public.patient_portal_actions(patient_id, created_at DESC);

ALTER TABLE public.patient_portal_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ppa_staff_select" ON public.patient_portal_actions;
CREATE POLICY "ppa_staff_select" ON public.patient_portal_actions
  FOR SELECT TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));

DROP POLICY IF EXISTS "ppa_staff_update" ON public.patient_portal_actions;
CREATE POLICY "ppa_staff_update" ON public.patient_portal_actions
  FOR UPDATE TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id))
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id));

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
  INTO p_id, rev, exp FROM public.patients WHERE share_token = _token LIMIT 1;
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
