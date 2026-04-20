-- 1. Add supersession breadcrumb columns
ALTER TABLE public.aligner_treatments
  ADD COLUMN IF NOT EXISTS superseded_from uuid REFERENCES public.aligner_treatments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS superseded_by   uuid REFERENCES public.aligner_treatments(id) ON DELETE SET NULL;

-- 2. Loosen status check (drop & recreate to include 'superseded')
DO $$
DECLARE
  _con text;
BEGIN
  SELECT conname INTO _con
  FROM pg_constraint
  WHERE conrelid = 'public.aligner_treatments'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';
  IF _con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.aligner_treatments DROP CONSTRAINT %I', _con);
  END IF;
END $$;

ALTER TABLE public.aligner_treatments
  ADD CONSTRAINT aligner_treatments_status_check
  CHECK (status IN ('active','paused','completed','cancelled','superseded'));

CREATE INDEX IF NOT EXISTS idx_aligner_treatments_superseded_from
  ON public.aligner_treatments(superseded_from) WHERE superseded_from IS NOT NULL;

-- 3. Supersede RPC: end old + start new in one transaction
CREATE OR REPLACE FUNCTION public.supersede_aligner_treatment(
  _old_id uuid,
  _new_total int,
  _new_days int,
  _new_plan_id uuid,
  _reason text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _old      public.aligner_treatments%ROWTYPE;
  _new_id   uuid;
  _uid      uuid := auth.uid();
  _i        int;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;

  SELECT * INTO _old FROM public.aligner_treatments WHERE id = _old_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'treatment not found'; END IF;

  IF NOT (
    public.has_role(_uid,'admin')
    OR public.has_role(_uid,'doctor')
    OR public.has_role(_uid,'coordinator')
    OR public.has_role(_uid,'clinical')
  ) THEN RAISE EXCEPTION 'forbidden: role'; END IF;

  IF NOT public.can_access_patient(_uid, _old.patient_id) THEN
    RAISE EXCEPTION 'forbidden: patient access';
  END IF;

  IF _new_total < 1 OR _new_days < 1 THEN
    RAISE EXCEPTION 'invalid total/days';
  END IF;

  -- Mark old as superseded so the partial-unique index frees the (patient,arch) slot
  UPDATE public.aligner_treatments
     SET status = 'superseded',
         updated_at = now(),
         notes = COALESCE(notes,'') ||
                 E'\n[' || to_char(now(),'YYYY-MM-DD') || '] Superseded: ' ||
                 COALESCE(_reason,'refinement')
   WHERE id = _old_id;

  -- New treatment row, linked back to old
  INSERT INTO public.aligner_treatments (
    patient_id, plan_id, arch, total_aligners, current_aligner_number,
    days_per_aligner, start_date, status, source, notes, created_by,
    primary_doctor_id, secondary_user_ids, assigned_designer_id,
    notify_patient, notify_doctor, superseded_from
  ) VALUES (
    _old.patient_id,
    COALESCE(_new_plan_id, _old.plan_id),
    _old.arch,
    _new_total,
    1,
    _new_days,
    CURRENT_DATE,
    'active',
    'refinement',
    'Refinement of ' || _old_id::text || ' — reason: ' || COALESCE(_reason,'refinement'),
    _uid,
    _old.primary_doctor_id,
    _old.secondary_user_ids,
    _old.assigned_designer_id,
    _old.notify_patient,
    _old.notify_doctor,
    _old_id
  )
  RETURNING id INTO _new_id;

  -- Back-link old to new
  UPDATE public.aligner_treatments SET superseded_by = _new_id WHERE id = _old_id;

  -- Pre-create change rows
  FOR _i IN 1.._new_total LOOP
    INSERT INTO public.aligner_changes (treatment_id, aligner_number, due_date)
    VALUES (_new_id, _i, (CURRENT_DATE + ((_i - 1) * _new_days))::date);
  END LOOP;

  RETURN _new_id;
END $$;

REVOKE ALL ON FUNCTION public.supersede_aligner_treatment(uuid,int,int,uuid,text) FROM public;
GRANT EXECUTE ON FUNCTION public.supersede_aligner_treatment(uuid,int,int,uuid,text) TO authenticated;