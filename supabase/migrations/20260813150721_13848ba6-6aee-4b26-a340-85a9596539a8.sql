CREATE OR REPLACE FUNCTION public.prevent_appointment_overlap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start time;
  v_end time;
  v_conflict record;
BEGIN
  IF NEW.provider_id IS NULL OR NEW.appointment_date IS NULL OR NEW.start_time IS NULL THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.is_deleted, false) THEN RETURN NEW; END IF;
  IF NEW.status IN ('cancelled', 'rejected', 'no_show') THEN RETURN NEW; END IF;

  v_start := NEW.start_time;
  v_end := COALESCE(NEW.end_time, NEW.start_time + (COALESCE(NEW.duration_minutes, 30) || ' minutes')::interval);

  SELECT a.id, a.start_time, a.end_time, a.duration_minutes
    INTO v_conflict
  FROM public.appointments a
  WHERE a.provider_id = NEW.provider_id
    AND a.appointment_date = NEW.appointment_date
    AND a.id <> NEW.id
    AND COALESCE(a.is_deleted, false) = false
    AND a.status NOT IN ('cancelled', 'rejected', 'no_show')
    AND v_start < COALESCE(a.end_time, a.start_time + (COALESCE(a.duration_minutes, 30) || ' minutes')::interval)
    AND v_end > a.start_time
  LIMIT 1;

  IF v_conflict.id IS NOT NULL THEN
    IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
      RAISE WARNING 'Overlapping appointment allowed by admin override (conflicts with %)', v_conflict.id;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'This provider already has an appointment from % to % on %. Pick another slot.',
      v_conflict.start_time,
      COALESCE(v_conflict.end_time, v_conflict.start_time + (COALESCE(v_conflict.duration_minutes, 30) || ' minutes')::interval),
      NEW.appointment_date;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_appointment_overlap ON public.appointments;
CREATE TRIGGER trg_prevent_appointment_overlap
BEFORE INSERT OR UPDATE OF provider_id, appointment_date, start_time, end_time, duration_minutes, status, is_deleted
ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.prevent_appointment_overlap();