-- =====================================================================
-- Phase 1: Lifecycle Event Bus + Production Job Context
-- =====================================================================

-- 1. Production jobs: upstream context columns (all nullable, no backfill)
ALTER TABLE public.production_jobs
  ADD COLUMN IF NOT EXISTS phase_id uuid REFERENCES public.phases(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS treatment_plan_id uuid REFERENCES public.treatment_plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tooth_selection jsonb,
  ADD COLUMN IF NOT EXISTS clinical_notes text,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS inherited_from_event_id uuid;

CREATE INDEX IF NOT EXISTS idx_jobs_phase
  ON public.production_jobs(phase_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_jobs_plan
  ON public.production_jobs(treatment_plan_id) WHERE is_deleted = false;

-- 2. Domain events ledger
CREATE TABLE IF NOT EXISTS public.domain_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_type text NOT NULL DEFAULT 'user',
  event_type text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  patient_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  caused_by_event_id uuid REFERENCES public.domain_events(id) ON DELETE SET NULL,
  depth integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  last_error text,
  processed_at timestamptz,
  CONSTRAINT chk_status CHECK (status IN ('pending','processing','processed','failed','dead')),
  CONSTRAINT chk_depth CHECK (depth >= 0 AND depth <= 5)
);

CREATE INDEX IF NOT EXISTS idx_events_status_time
  ON public.domain_events(status, occurred_at) WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS idx_events_patient
  ON public.domain_events(patient_id, occurred_at DESC) WHERE patient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_type
  ON public.domain_events(event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_aggregate
  ON public.domain_events(aggregate_type, aggregate_id, occurred_at DESC);

ALTER TABLE public.domain_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read all events"
  ON public.domain_events FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Patient-scoped event read"
  ON public.domain_events FOR SELECT
  USING (
    patient_id IS NOT NULL
    AND public.can_access_patient(auth.uid(), patient_id)
  );

-- No INSERT/UPDATE policies — writes flow through emit_event() (SECURITY DEFINER)
-- and the dispatcher edge function (service role).

-- 3. Reaction registry
CREATE TABLE IF NOT EXISTS public.event_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  name text NOT NULL,
  handler text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_critical boolean NOT NULL DEFAULT false,
  run_order integer NOT NULL DEFAULT 100,
  condition jsonb NOT NULL DEFAULT '{}'::jsonb,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_type, name)
);

CREATE INDEX IF NOT EXISTS idx_reactions_event_active
  ON public.event_reactions(event_type, run_order) WHERE is_active = true;

ALTER TABLE public.event_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage reactions"
  ON public.event_reactions FOR ALL
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER trg_reactions_updated_at
  BEFORE UPDATE ON public.event_reactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4. Per-reaction execution log (idempotency + observability)
CREATE TABLE IF NOT EXISTS public.event_reaction_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.domain_events(id) ON DELETE CASCADE,
  reaction_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_run_status CHECK (status IN ('pending','running','succeeded','failed','skipped','dead')),
  UNIQUE (event_id, reaction_name)
);

CREATE INDEX IF NOT EXISTS idx_reaction_runs_event ON public.event_reaction_runs(event_id);
CREATE INDEX IF NOT EXISTS idx_reaction_runs_status ON public.event_reaction_runs(status, created_at);

ALTER TABLE public.event_reaction_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read reaction runs"
  ON public.event_reaction_runs FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

-- 5. emit_event RPC — single entrypoint for any module
CREATE OR REPLACE FUNCTION public.emit_event(
  _event_type text,
  _aggregate_type text,
  _aggregate_id uuid,
  _patient_id uuid DEFAULT NULL,
  _payload jsonb DEFAULT '{}'::jsonb,
  _caused_by uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _new_id uuid;
  _depth integer := 0;
  _actor uuid := auth.uid();
  _actor_type text := CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF _caused_by IS NOT NULL THEN
    SELECT depth + 1 INTO _depth FROM public.domain_events WHERE id = _caused_by;
    IF _depth IS NULL THEN _depth := 0; END IF;
    IF _depth > 5 THEN
      RAISE WARNING 'emit_event: max chain depth exceeded for %', _event_type;
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.domain_events (
    event_type, aggregate_type, aggregate_id, patient_id,
    payload, caused_by_event_id, depth, actor_id, actor_type,
    next_attempt_at
  ) VALUES (
    _event_type, _aggregate_type, _aggregate_id, _patient_id,
    COALESCE(_payload, '{}'::jsonb), _caused_by, _depth, _actor, _actor_type,
    now()
  )
  RETURNING id INTO _new_id;

  RETURN _new_id;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'emit_event failed for %: %', _event_type, SQLERRM;
  RETURN NULL;
END;
$$;

-- 6. Wire log_state_change to also emit a domain event (best-effort)
CREATE OR REPLACE FUNCTION public.log_state_change(
  _entity_type text, _entity_id uuid, _patient_id uuid,
  _action text, _reason text,
  _old_value text DEFAULT NULL, _new_value text DEFAULT NULL,
  _recipients uuid[] DEFAULT ARRAY[]::uuid[], _link text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _uname text;
  _subject text;
  _body text;
  _r uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;

  SELECT COALESCE(display_name, email, 'User') INTO _uname
  FROM public.profiles WHERE user_id = _uid;

  _subject := initcap(replace(_entity_type, '_', ' ')) || ': ' || _action;
  _body := COALESCE(_uname, 'User') || ' — ' || _action ||
           CASE WHEN _old_value IS NOT NULL OR _new_value IS NOT NULL
                THEN ' (' || COALESCE(_old_value,'∅') || ' → ' || COALESCE(_new_value,'∅') || ')'
                ELSE '' END ||
           CASE WHEN _reason IS NOT NULL AND length(trim(_reason)) > 0
                THEN E'\nReason: ' || _reason ELSE '' END;

  IF _patient_id IS NOT NULL THEN
    INSERT INTO public.communications (
      sender_id, sender_name, case_id, subject, message, content,
      recipient_ids, related_id, related_type, type
    ) VALUES (
      _uid, _uname, _patient_id, _subject, _body, _body,
      to_jsonb(_recipients), _entity_id, _entity_type, 'state_change'
    );
  END IF;

  INSERT INTO public.audit_logs (
    user_id, user_name, action, target_type, target_id, target_name,
    old_value, new_value, details, severity
  ) VALUES (
    _uid, _uname, _action, _entity_type, _entity_id, _entity_type,
    _old_value, _new_value, _reason, 'info'
  );

  IF array_length(_recipients, 1) > 0 THEN
    FOREACH _r IN ARRAY _recipients LOOP
      IF _r IS NOT NULL AND _r <> _uid THEN
        INSERT INTO public.notifications (user_id, title, body, link)
        VALUES (_r, _subject, _body, _link);
      END IF;
    END LOOP;
  END IF;

  -- Best-effort event emission for the bus (does not block on failure)
  BEGIN
    PERFORM public.emit_event(
      _entity_type || '.' || _action,
      _entity_type,
      _entity_id,
      _patient_id,
      jsonb_build_object(
        'old_value', _old_value,
        'new_value', _new_value,
        'reason', _reason,
        'actor_name', _uname,
        'recipients', to_jsonb(_recipients),
        'link', _link
      ),
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'log_state_change: emit_event failed: %', SQLERRM;
  END;
END;
$$;

-- 7. Seed the first reaction: plan.approved → create production job
INSERT INTO public.event_reactions (event_type, name, handler, is_active, is_critical, run_order, condition, description)
VALUES
  ('treatment_plan.approve', 'create_production_job', 'create_production_job', true, false, 100, '{}'::jsonb,
   'When a treatment plan is approved, create a production job carrying full clinical context. Idempotent — skips if a non-deleted job already exists for the plan.'),
  ('treatment_plan.publish', 'create_production_job', 'create_production_job', false, false, 100, '{}'::jsonb,
   'Optional: also create a job on plan publication.')
ON CONFLICT (event_type, name) DO NOTHING;
