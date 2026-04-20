-- Standard updated_at helper (idempotent)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ========== Tables ==========
CREATE TABLE public.aligner_treatments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  plan_id uuid,
  arch text NOT NULL CHECK (arch IN ('upper','lower','both')),
  total_aligners integer NOT NULL CHECK (total_aligners > 0 AND total_aligners <= 200),
  current_aligner_number integer NOT NULL DEFAULT 1 CHECK (current_aligner_number >= 1),
  start_date date NOT NULL,
  days_per_aligner integer NOT NULL DEFAULT 14 CHECK (days_per_aligner BETWEEN 1 AND 90),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','cancelled')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','plan_feasibility','voice')),
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX aligner_treatments_one_active_per_arch
  ON public.aligner_treatments(patient_id, arch) WHERE status = 'active';
CREATE INDEX aligner_treatments_patient_idx ON public.aligner_treatments(patient_id, status);
CREATE INDEX aligner_treatments_plan_idx ON public.aligner_treatments(plan_id);

CREATE TABLE public.aligner_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id uuid NOT NULL REFERENCES public.aligner_treatments(id) ON DELETE CASCADE,
  aligner_number integer NOT NULL CHECK (aligner_number >= 1),
  due_date date NOT NULL,
  confirmed_at timestamptz,
  confirmed_via text CHECK (confirmed_via IN ('email','portal','doctor','agent')),
  notes text,
  photo_url text,
  email_sent_at timestamptz,
  overdue_alert_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (treatment_id, aligner_number)
);

CREATE INDEX aligner_changes_due_idx ON public.aligner_changes(due_date) WHERE confirmed_at IS NULL;
CREATE INDEX aligner_changes_treatment_idx ON public.aligner_changes(treatment_id, aligner_number);

CREATE TABLE public.aligner_confirm_tokens (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id uuid NOT NULL REFERENCES public.aligner_treatments(id) ON DELETE CASCADE,
  aligner_number integer NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX aligner_tokens_treatment_idx ON public.aligner_confirm_tokens(treatment_id, aligner_number);

CREATE TRIGGER aligner_treatments_updated
  BEFORE UPDATE ON public.aligner_treatments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ========== RLS ==========
ALTER TABLE public.aligner_treatments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aligner_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aligner_confirm_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "treatments readable by patient access"
  ON public.aligner_treatments FOR SELECT
  USING (public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "treatments writable by clinical/admin with access"
  ON public.aligner_treatments FOR INSERT
  WITH CHECK (
    public.can_access_patient(auth.uid(), patient_id)
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'doctor') OR public.has_role(auth.uid(), 'clinical') OR public.has_role(auth.uid(), 'coordinator'))
  );

CREATE POLICY "treatments updatable by clinical/admin with access"
  ON public.aligner_treatments FOR UPDATE
  USING (
    public.can_access_patient(auth.uid(), patient_id)
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'doctor') OR public.has_role(auth.uid(), 'clinical') OR public.has_role(auth.uid(), 'coordinator'))
  );

CREATE POLICY "treatments deletable by admin"
  ON public.aligner_treatments FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "changes readable by patient access"
  ON public.aligner_changes FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.aligner_treatments t WHERE t.id = treatment_id AND public.can_access_patient(auth.uid(), t.patient_id)));

CREATE POLICY "changes writable by clinical/admin"
  ON public.aligner_changes FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.aligner_treatments t WHERE t.id = treatment_id
    AND public.can_access_patient(auth.uid(), t.patient_id)
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'doctor') OR public.has_role(auth.uid(), 'clinical') OR public.has_role(auth.uid(), 'coordinator'))));

CREATE POLICY "changes updatable by clinical/admin or self-patient"
  ON public.aligner_changes FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.aligner_treatments t WHERE t.id = treatment_id AND public.can_access_patient(auth.uid(), t.patient_id)));

CREATE POLICY "tokens admin only"
  ON public.aligner_confirm_tokens FOR ALL
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ========== reschedule_aligner_series ==========
CREATE OR REPLACE FUNCTION public.reschedule_aligner_series(
  _treatment_id uuid,
  _confirmed_aligner integer,
  _confirmed_on date
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _days integer;
  _total integer;
  _i integer;
BEGIN
  SELECT days_per_aligner, total_aligners INTO _days, _total
  FROM public.aligner_treatments WHERE id = _treatment_id FOR UPDATE;
  IF _days IS NULL THEN RAISE EXCEPTION 'treatment not found'; END IF;

  UPDATE public.aligner_changes
  SET confirmed_at = _confirmed_on::timestamptz,
      confirmed_via = COALESCE(confirmed_via, 'email')
  WHERE treatment_id = _treatment_id AND aligner_number = _confirmed_aligner;

  UPDATE public.aligner_treatments
  SET current_aligner_number = GREATEST(current_aligner_number, _confirmed_aligner + 1),
      status = CASE WHEN _confirmed_aligner >= _total THEN 'completed' ELSE status END,
      updated_at = now()
  WHERE id = _treatment_id;

  _i := _confirmed_aligner + 1;
  WHILE _i <= _total LOOP
    UPDATE public.aligner_changes
    SET due_date = (_confirmed_on + ((_i - _confirmed_aligner) * _days) * interval '1 day')::date,
        overdue_alert_sent_at = NULL,
        email_sent_at = NULL
    WHERE treatment_id = _treatment_id AND aligner_number = _i AND confirmed_at IS NULL;
    _i := _i + 1;
  END LOOP;
END;
$$;

INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES ('aligner_skill', true, 'Enable Aligner Monitoring Skill (treatments, daily checks, patient confirm flow)')
ON CONFLICT (name) DO UPDATE SET enabled = true;