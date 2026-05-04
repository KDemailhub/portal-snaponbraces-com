-- Phase H: public booking via provider share token

CREATE TABLE IF NOT EXISTS public.provider_booking_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL,
  token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  label text,
  pin_hash text,
  duration_minutes int NOT NULL DEFAULT 30,
  slot_start_hour int NOT NULL DEFAULT 9,   -- 24h
  slot_end_hour   int NOT NULL DEFAULT 18,
  weekdays int[] NOT NULL DEFAULT ARRAY[1,2,3,4,5], -- ISO 1=Mon..7=Sun
  lookahead_days int NOT NULL DEFAULT 14,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

ALTER TABLE public.provider_booking_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin manage booking tokens" ON public.provider_booking_tokens
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Provider manage own booking tokens" ON public.provider_booking_tokens
  FOR ALL TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_pbt_provider ON public.provider_booking_tokens(provider_id);

-- Issue/revoke helper for staff
CREATE OR REPLACE FUNCTION public.upsert_booking_token(
  _provider_id uuid,
  _label text DEFAULT NULL,
  _duration_minutes int DEFAULT 30,
  _slot_start_hour int DEFAULT 9,
  _slot_end_hour int DEFAULT 18,
  _weekdays int[] DEFAULT ARRAY[1,2,3,4,5],
  _lookahead_days int DEFAULT 14,
  _expires_in_days int DEFAULT NULL,
  _pin text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _tok uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF NOT (has_role(auth.uid(),'admin') OR auth.uid() = _provider_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  INSERT INTO public.provider_booking_tokens(
    provider_id, label, duration_minutes, slot_start_hour, slot_end_hour,
    weekdays, lookahead_days, created_by,
    expires_at,
    pin_hash
  ) VALUES (
    _provider_id, _label, coalesce(_duration_minutes,30),
    coalesce(_slot_start_hour,9), coalesce(_slot_end_hour,18),
    coalesce(_weekdays, ARRAY[1,2,3,4,5]),
    coalesce(_lookahead_days,14), auth.uid(),
    CASE WHEN _expires_in_days IS NOT NULL THEN now() + make_interval(days => _expires_in_days) END,
    CASE WHEN _pin IS NOT NULL AND length(_pin) BETWEEN 4 AND 12
         THEN encode(digest(convert_to('booking:' || _pin, 'UTF8'), 'sha256'), 'hex')
         ELSE NULL END
  ) RETURNING token INTO _tok;
  RETURN _tok;
END $$;

CREATE OR REPLACE FUNCTION public.revoke_booking_token(_token uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _provider uuid;
BEGIN
  SELECT provider_id INTO _provider FROM public.provider_booking_tokens WHERE token = _token;
  IF _provider IS NULL THEN RETURN; END IF;
  IF NOT (has_role(auth.uid(),'admin') OR auth.uid() = _provider) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  UPDATE public.provider_booking_tokens SET revoked_at = now() WHERE token = _token;
END $$;

-- Public: list open slots for a provider booking token
CREATE OR REPLACE FUNCTION public.get_public_booking_slots(_token uuid, _pin text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
  cfg record;
  slots jsonb := '[]'::jsonb;
  d date;
  end_d date;
  cur timestamptz;
  day_end timestamptz;
  busy_set jsonb := '[]'::jsonb;
  provider_name text;
BEGIN
  SELECT * INTO cfg FROM public.provider_booking_tokens WHERE token = _token;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF cfg.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF cfg.expires_at IS NOT NULL AND cfg.expires_at < now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF cfg.pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF encode(digest(convert_to('booking:' || _pin, 'UTF8'), 'sha256'), 'hex') <> cfg.pin_hash THEN
      RETURN jsonb_build_object('error','bad_pin');
    END IF;
  END IF;

  SELECT display_name INTO provider_name FROM public.profiles WHERE user_id = cfg.provider_id;

  d := current_date;
  end_d := current_date + cfg.lookahead_days;

  WHILE d <= end_d LOOP
    IF (extract(isodow FROM d)::int) = ANY(cfg.weekdays) THEN
      cur := (d::text || ' ' || lpad(cfg.slot_start_hour::text,2,'0') || ':00')::timestamptz;
      day_end := (d::text || ' ' || lpad(cfg.slot_end_hour::text,2,'0') || ':00')::timestamptz;
      WHILE cur + make_interval(mins => cfg.duration_minutes) <= day_end LOOP
        IF cur > now() AND NOT EXISTS (
          SELECT 1 FROM public.appointments a
          WHERE a.provider_id = cfg.provider_id
            AND coalesce(a.is_deleted,false) = false
            AND a.status NOT IN ('cancelled','no_show','rejected')
            AND a.appointment_date = d
            AND a.start_time = (cur AT TIME ZONE 'UTC')::time
        ) THEN
          slots := slots || jsonb_build_object('start_at', cur, 'duration', cfg.duration_minutes);
        END IF;
        cur := cur + make_interval(mins => cfg.duration_minutes);
      END LOOP;
    END IF;
    d := d + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'provider', jsonb_build_object('id', cfg.provider_id, 'name', coalesce(provider_name,'Provider')),
    'duration_minutes', cfg.duration_minutes,
    'slots', slots
  );
END $$;

-- Public: create a pending appointment via booking token
CREATE OR REPLACE FUNCTION public.create_public_booking(
  _token uuid,
  _patient_name text,
  _contact_phone text,
  _contact_email text,
  _start_at timestamptz,
  _notes text DEFAULT NULL,
  _pin text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  cfg record;
  pat_id uuid;
  appt_id uuid;
BEGIN
  SELECT * INTO cfg FROM public.provider_booking_tokens WHERE token = _token;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF cfg.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF cfg.expires_at IS NOT NULL AND cfg.expires_at < now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF cfg.pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF encode(digest(convert_to('booking:' || _pin, 'UTF8'), 'sha256'), 'hex') <> cfg.pin_hash THEN
      RETURN jsonb_build_object('error','bad_pin');
    END IF;
  END IF;
  IF _patient_name IS NULL OR length(trim(_patient_name)) < 2 THEN
    RETURN jsonb_build_object('error','invalid_name');
  END IF;
  IF (_contact_phone IS NULL OR length(trim(_contact_phone)) < 6)
     AND (_contact_email IS NULL OR length(trim(_contact_email)) < 5) THEN
    RETURN jsonb_build_object('error','contact_required');
  END IF;
  IF _start_at <= now() THEN RETURN jsonb_build_object('error','invalid_slot'); END IF;

  -- conflict check
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.provider_id = cfg.provider_id
      AND coalesce(a.is_deleted,false) = false
      AND a.status NOT IN ('cancelled','no_show','rejected')
      AND a.appointment_date = _start_at::date
      AND a.start_time = (_start_at AT TIME ZONE 'UTC')::time
  ) THEN
    RETURN jsonb_build_object('error','slot_taken');
  END IF;

  -- create lightweight patient stub
  INSERT INTO public.patients(patient_name, contact_phone, contact_email, primary_user_id, user_id)
  VALUES (trim(_patient_name), nullif(trim(_contact_phone),''), nullif(trim(_contact_email),''), cfg.provider_id, cfg.provider_id)
  RETURNING id INTO pat_id;

  INSERT INTO public.appointments(
    patient_id, provider_id, appointment_date, start_time, end_time,
    duration_minutes, type, status, notes, created_by
  ) VALUES (
    pat_id, cfg.provider_id, _start_at::date,
    (_start_at AT TIME ZONE 'UTC')::time,
    ((_start_at + make_interval(mins => cfg.duration_minutes)) AT TIME ZONE 'UTC')::time,
    cfg.duration_minutes, 'consultation', 'pending_confirmation',
    coalesce(_notes,'') || E'\n[Public booking via token]', cfg.provider_id
  ) RETURNING id INTO appt_id;

  RETURN jsonb_build_object('ok', true, 'appointment_id', appt_id, 'patient_id', pat_id);
END $$;

GRANT EXECUTE ON FUNCTION public.get_public_booking_slots(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(uuid, text, text, text, timestamptz, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_booking_token(uuid, text, int, int, int, int[], int, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_booking_token(uuid) TO authenticated;
