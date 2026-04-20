-- Manual adjust of a single aligner's due date (does NOT confirm it)
-- Shifts all subsequent unconfirmed stages by the same delta, preserving the interval.
-- Restricted to admin/doctor/clinical/coordinator with patient access (RLS on aligner_changes update).
CREATE OR REPLACE FUNCTION public.adjust_aligner_due_date(
  _treatment_id uuid,
  _aligner_number integer,
  _new_due_date date,
  _reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _old_due date;
  _delta integer;
  _total integer;
  _patient uuid;
  _is_confirmed boolean;
BEGIN
  -- Authorization: only superior roles, never patients
  IF public.has_role(auth.uid(), 'patient') THEN
    RAISE EXCEPTION 'Patients cannot adjust schedule';
  END IF;
  IF NOT (public.has_role(auth.uid(), 'admin')
       OR public.has_role(auth.uid(), 'doctor')
       OR public.has_role(auth.uid(), 'clinical')
       OR public.has_role(auth.uid(), 'coordinator')) THEN
    RAISE EXCEPTION 'Not authorized to adjust aligner schedule';
  END IF;

  SELECT total_aligners, patient_id INTO _total, _patient
  FROM public.aligner_treatments WHERE id = _treatment_id FOR UPDATE;
  IF _total IS NULL THEN RAISE EXCEPTION 'treatment not found'; END IF;

  IF NOT public.can_access_patient(auth.uid(), _patient) THEN
    RAISE EXCEPTION 'No access to this patient';
  END IF;

  SELECT due_date, confirmed_at IS NOT NULL
    INTO _old_due, _is_confirmed
  FROM public.aligner_changes
  WHERE treatment_id = _treatment_id AND aligner_number = _aligner_number;
  IF _old_due IS NULL THEN RAISE EXCEPTION 'aligner stage not found'; END IF;
  IF _is_confirmed THEN RAISE EXCEPTION 'Cannot adjust a confirmed stage; use backtrack/fast-track instead'; END IF;

  _delta := _new_due_date - _old_due;
  IF _delta = 0 THEN RETURN; END IF;

  -- Shift this stage and every later unconfirmed stage by the same delta (interval preserved)
  UPDATE public.aligner_changes
  SET due_date = (due_date + _delta * interval '1 day')::date,
      overdue_alert_sent_at = NULL,
      email_sent_at = NULL
  WHERE treatment_id = _treatment_id
    AND aligner_number >= _aligner_number
    AND confirmed_at IS NULL;

  -- Audit trail
  INSERT INTO public.edit_history (entity_type, entity_id, field_name, old_value, new_value, edited_by)
  VALUES (
    'aligner_change', _treatment_id, 'aligner_' || _aligner_number || '_due_date',
    _old_due::text, _new_due_date::text, auth.uid()
  );

  IF _reason IS NOT NULL AND length(trim(_reason)) > 0 THEN
    INSERT INTO public.edit_history (entity_type, entity_id, field_name, old_value, new_value, edited_by)
    VALUES ('aligner_change', _treatment_id, 'adjust_reason', NULL, _reason, auth.uid());
  END IF;

  UPDATE public.aligner_treatments SET updated_at = now() WHERE id = _treatment_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.adjust_aligner_due_date(uuid, integer, date, text) TO authenticated;