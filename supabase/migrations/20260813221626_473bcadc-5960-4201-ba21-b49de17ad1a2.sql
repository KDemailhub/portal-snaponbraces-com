-- parity: before
SELECT public.access_parity_take('pre_appt_tz');

-- 1. Practice timezone helper (single source for SQL paths)
CREATE OR REPLACE FUNCTION public.practice_tz()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT nullif(trim(timezone), '') FROM public.booking_link_settings WHERE id = true),
    'Asia/Kolkata'
  );
$$;
GRANT EXECUTE ON FUNCTION public.practice_tz() TO authenticated, anon, service_role;

-- 2. Public booking: store practice-local wall clock (appointment_date/start_time are timezone-less)
CREATE OR REPLACE FUNCTION public.create_public_booking(_token uuid, _patient_name text, _contact_phone text, _contact_email text, _start_at timestamp with time zone, _notes text DEFAULT NULL::text, _pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  cfg record;
  pat_id uuid;
  appt_id uuid;
  tz text := public.practice_tz();
  local_start timestamp;
BEGIN
  SELECT * INTO cfg FROM public.provider_booking_tokens WHERE token = _token;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF cfg.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF cfg.expires_at IS NOT NULL AND cfg.expires_at < now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF cfg.pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF encode(extensions.digest(convert_to('booking:' || _pin, 'UTF8'), 'sha256'), 'hex') <> cfg.pin_hash THEN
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

  local_start := _start_at AT TIME ZONE tz;

  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.provider_id = cfg.provider_id
      AND coalesce(a.is_deleted,false) = false
      AND a.status NOT IN ('cancelled','no_show','rejected')
      AND a.appointment_date = local_start::date
      AND a.start_time = local_start::time
  ) THEN
    RETURN jsonb_build_object('error','slot_taken');
  END IF;

  INSERT INTO public.patients(patient_name, contact_phone, contact_email, primary_user_id, user_id)
  VALUES (trim(_patient_name), nullif(trim(_contact_phone),''), nullif(trim(_contact_email),''), cfg.provider_id, cfg.provider_id)
  RETURNING id INTO pat_id;

  INSERT INTO public.appointments(
    patient_id, provider_id, appointment_date, start_time, end_time,
    duration_minutes, type, status, notes, created_by
  ) VALUES (
    pat_id, cfg.provider_id, local_start::date,
    local_start::time,
    (local_start + make_interval(mins => cfg.duration_minutes))::time,
    cfg.duration_minutes, 'consultation', 'pending_confirmation',
    coalesce(_notes,'') || E'\n[Public booking via token]', cfg.provider_id
  ) RETURNING id INTO appt_id;

  RETURN jsonb_build_object('ok', true, 'appointment_id', appt_id, 'patient_id', pat_id);
END $function$;

-- 3. Slot generation in practice-local time, and busy-check against local wall clock
CREATE OR REPLACE FUNCTION public.get_public_booking_slots(_token uuid, _pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  cfg record;
  slots jsonb := '[]'::jsonb;
  d date;
  end_d date;
  cur timestamptz;
  day_end timestamptz;
  provider_name text;
  tz text := public.practice_tz();
  local_cur timestamp;
BEGIN
  SELECT * INTO cfg FROM public.provider_booking_tokens WHERE token = _token;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF cfg.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF cfg.expires_at IS NOT NULL AND cfg.expires_at < now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF cfg.pin_hash IS NOT NULL THEN
    IF _pin IS NULL OR length(_pin) = 0 THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF encode(extensions.digest(convert_to('booking:' || _pin, 'UTF8'), 'sha256'), 'hex') <> cfg.pin_hash THEN
      RETURN jsonb_build_object('error','bad_pin');
    END IF;
  END IF;

  SELECT display_name INTO provider_name FROM public.profiles WHERE user_id = cfg.provider_id;

  d := (now() AT TIME ZONE tz)::date;
  end_d := d + cfg.lookahead_days;

  WHILE d <= end_d LOOP
    IF (extract(isodow FROM d)::int) = ANY(cfg.weekdays) THEN
      cur := ((d::text || ' ' || lpad(cfg.slot_start_hour::text,2,'0') || ':00')::timestamp) AT TIME ZONE tz;
      day_end := ((d::text || ' ' || lpad(cfg.slot_end_hour::text,2,'0') || ':00')::timestamp) AT TIME ZONE tz;
      WHILE cur + make_interval(mins => cfg.duration_minutes) <= day_end LOOP
        local_cur := cur AT TIME ZONE tz;
        IF cur > now() AND NOT EXISTS (
          SELECT 1 FROM public.appointments a
          WHERE a.provider_id = cfg.provider_id
            AND coalesce(a.is_deleted,false) = false
            AND a.status NOT IN ('cancelled','no_show','rejected')
            AND a.appointment_date = local_cur::date
            AND a.start_time = local_cur::time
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
END $function$;

-- 4. end_time is always derived from start_time + duration_minutes
CREATE OR REPLACE FUNCTION public.appointments_sync_end_time()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.start_time IS NOT NULL THEN
    NEW.end_time := (NEW.start_time + make_interval(mins => coalesce(NEW.duration_minutes, 30)))::time;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_appointments_sync_end_time ON public.appointments;
CREATE TRIGGER trg_appointments_sync_end_time
BEFORE INSERT OR UPDATE OF start_time, duration_minutes, end_time ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.appointments_sync_end_time();

-- backfill only the always-empty derived column (start_time untouched)
UPDATE public.appointments
SET end_time = (start_time + make_interval(mins => coalesce(duration_minutes, 30)))::time
WHERE end_time IS NULL AND start_time IS NOT NULL;

-- parity: after
SELECT public.access_parity_take('post_appt_tz');