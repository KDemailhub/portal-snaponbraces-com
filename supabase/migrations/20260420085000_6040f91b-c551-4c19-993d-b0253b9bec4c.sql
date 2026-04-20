
-- RPC: adjust_aligner_schedule
-- Allows admin/doctor/clinical/coordinator with patient access to mid-course
-- change total_aligners and/or days_per_aligner. Re-bases all UNCONFIRMED future
-- changes from the last confirmed aligner (or start_date if none confirmed).
-- Adds/removes rows as needed. Logs an edit_history entry.
CREATE OR REPLACE FUNCTION public.adjust_aligner_schedule(
  _treatment_id uuid,
  _new_total integer,
  _new_days integer,
  _reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _t public.aligner_treatments;
  _pid uuid;
  _can boolean;
  _last_confirmed_n integer;
  _last_confirmed_on date;
  _anchor_n integer;
  _anchor_date date;
  _i integer;
BEGIN
  SELECT * INTO _t FROM public.aligner_treatments WHERE id = _treatment_id FOR UPDATE;
  IF _t.id IS NULL THEN RAISE EXCEPTION 'Treatment not found'; END IF;

  -- Authorisation: admin OR clinical roles with patient access
  _can := public.has_role(auth.uid(), 'admin')
       OR (public.can_access_patient(auth.uid(), _t.patient_id) AND (
            public.has_role(auth.uid(), 'doctor')
            OR public.has_role(auth.uid(), 'clinical')
            OR public.has_role(auth.uid(), 'coordinator')
          ));
  IF NOT _can THEN RAISE EXCEPTION 'Not authorised to adjust schedule'; END IF;

  IF _new_total < 1 OR _new_days < 1 THEN
    RAISE EXCEPTION 'Invalid total or days';
  END IF;

  -- Anchor: last confirmed aligner, or aligner 0 (start_date - days) if none.
  SELECT aligner_number, confirmed_at::date
    INTO _last_confirmed_n, _last_confirmed_on
  FROM public.aligner_changes
  WHERE treatment_id = _treatment_id AND confirmed_at IS NOT NULL
  ORDER BY aligner_number DESC LIMIT 1;

  IF _last_confirmed_n IS NULL THEN
    _anchor_n := 0;
    _anchor_date := _t.start_date - (_new_days * interval '1 day');
  ELSE
    -- can't shrink below confirmed
    IF _new_total < _last_confirmed_n THEN
      RAISE EXCEPTION 'Cannot reduce total below already-confirmed aligner #%', _last_confirmed_n;
    END IF;
    _anchor_n := _last_confirmed_n;
    _anchor_date := _last_confirmed_on;
  END IF;

  -- Remove any unconfirmed rows beyond the new total
  DELETE FROM public.aligner_changes
   WHERE treatment_id = _treatment_id
     AND aligner_number > _new_total
     AND confirmed_at IS NULL;

  -- Re-base / insert rows from anchor+1 .. _new_total
  _i := _anchor_n + 1;
  WHILE _i <= _new_total LOOP
    INSERT INTO public.aligner_changes(treatment_id, aligner_number, due_date)
    VALUES (_treatment_id, _i, (_anchor_date + ((_i - _anchor_n) * _new_days) * interval '1 day')::date)
    ON CONFLICT DO NOTHING;

    UPDATE public.aligner_changes
       SET due_date = (_anchor_date + ((_i - _anchor_n) * _new_days) * interval '1 day')::date,
           overdue_alert_sent_at = NULL,
           email_sent_at = NULL
     WHERE treatment_id = _treatment_id
       AND aligner_number = _i
       AND confirmed_at IS NULL;

    _i := _i + 1;
  END LOOP;

  UPDATE public.aligner_treatments
     SET total_aligners = _new_total,
         days_per_aligner = _new_days,
         status = CASE WHEN status = 'completed' AND _new_total > current_aligner_number THEN 'active' ELSE status END,
         updated_at = now()
   WHERE id = _treatment_id;

  INSERT INTO public.edit_history(entity_type, entity_id, field_name, old_value, new_value, edited_by)
  VALUES ('aligner_treatment', _treatment_id, 'schedule',
          format('total=%s,days=%s', _t.total_aligners, _t.days_per_aligner),
          format('total=%s,days=%s | %s', _new_total, _new_days, COALESCE(_reason, '')),
          COALESCE(auth.uid(), _t.created_by));
END;
$$;

-- Need a unique constraint to support ON CONFLICT
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname='public'
      AND indexname='aligner_changes_treatment_aligner_uniq'
  ) THEN
    CREATE UNIQUE INDEX aligner_changes_treatment_aligner_uniq
      ON public.aligner_changes(treatment_id, aligner_number);
  END IF;
END $$;
