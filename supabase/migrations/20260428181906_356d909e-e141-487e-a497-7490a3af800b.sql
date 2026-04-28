
-- ============================================================
-- Phase 1: entity_links + journeys + journey_steps + inbox RPC
-- ============================================================

-- ------------------------------------------------------------
-- 1. entity_links: typed graph between any two project entities
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.entity_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_kind   text NOT NULL,       -- 'patient' | 'invoice' | 'production_job' | 'lead' | 'aligner_treatment' | ...
  from_id     uuid NOT NULL,
  to_kind     text NOT NULL,
  to_id       uuid NOT NULL,
  rel_type    text NOT NULL,       -- 'family_member' | 'referred_by' | 'related_case' | 'spouse' | 'guardian' | ...
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  CONSTRAINT entity_links_no_self CHECK (NOT (from_kind = to_kind AND from_id = to_id))
);

CREATE UNIQUE INDEX IF NOT EXISTS entity_links_uniq
  ON public.entity_links (from_kind, from_id, to_kind, to_id, rel_type);
CREATE INDEX IF NOT EXISTS entity_links_from_idx ON public.entity_links (from_kind, from_id);
CREATE INDEX IF NOT EXISTS entity_links_to_idx   ON public.entity_links (to_kind, to_id);
CREATE INDEX IF NOT EXISTS entity_links_rel_idx  ON public.entity_links (rel_type);

ALTER TABLE public.entity_links ENABLE ROW LEVEL SECURITY;

-- Helper: can the user "see" an arbitrary (kind,id)? Conservative — we only
-- whitelist kinds we already have an RLS path for. Unknown kinds → admin only.
CREATE OR REPLACE FUNCTION public.can_access_entity(_user_id uuid, _kind text, _id uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF _user_id IS NULL OR _id IS NULL OR _kind IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  IF _kind = 'patient' THEN
    RETURN public.can_access_patient(_user_id, _id);
  ELSIF _kind = 'production_job' THEN
    RETURN public.can_access_job(_user_id, _id);
  ELSIF _kind = 'treatment_plan' THEN
    RETURN public.can_access_plan_by_id(_user_id, _id);
  ELSIF _kind = 'invoice' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = _id
        AND (i.patient_id IS NULL OR public.can_access_patient(_user_id, i.patient_id))
    );
  ELSIF _kind = 'aligner_treatment' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.aligner_treatments t
      WHERE t.id = _id AND public.can_access_patient(_user_id, t.patient_id)
    );
  ELSIF _kind = 'case_request' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = _id
        AND (cr.user_id = _user_id
             OR (cr.patient_id IS NOT NULL AND public.can_access_patient(_user_id, cr.patient_id)))
    );
  ELSIF _kind = 'lead' THEN
    -- Leads have no parent patient yet; restrict to sales/coordinator/admin/customer_agent
    RETURN public.has_role(_user_id, 'sales')
        OR public.has_role(_user_id, 'coordinator')
        OR public.has_role(_user_id, 'customer_agent');
  END IF;

  RETURN false;
END;
$$;

CREATE POLICY entity_links_select ON public.entity_links
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.can_access_entity(auth.uid(), from_kind, from_id)
    OR public.can_access_entity(auth.uid(), to_kind, to_id)
  );

CREATE POLICY entity_links_insert ON public.entity_links
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND (
      public.has_role(auth.uid(), 'admin')
      OR (
        public.can_access_entity(auth.uid(), from_kind, from_id)
        AND public.can_access_entity(auth.uid(), to_kind, to_id)
      )
    )
  );

CREATE POLICY entity_links_delete ON public.entity_links
  FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR created_by = auth.uid()
  );

-- ------------------------------------------------------------
-- 2. journeys: explicit workflow tracker
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journeys (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL,        -- 'aligner_case' | 'clinic_case' | 'lead_to_consult' | 'lab_order'
  subject_kind    text NOT NULL,        -- 'patient' | 'lead' | 'case_request'
  subject_id      uuid NOT NULL,
  patient_id      uuid,                 -- denormalised for RLS speed; null for leads
  goal            text,                 -- short human description: "Complete upper-arch aligner therapy"
  current_stage   text,                 -- free-form, app decides (e.g. 'records_pending')
  status          text NOT NULL DEFAULT 'active', -- 'active' | 'paused' | 'completed' | 'cancelled'
  owner_user_id   uuid,                 -- whose plate it lives on
  sla_due_at      timestamptz,          -- next SLA tick
  started_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid
);

CREATE INDEX IF NOT EXISTS journeys_subject_idx   ON public.journeys (subject_kind, subject_id);
CREATE INDEX IF NOT EXISTS journeys_patient_idx   ON public.journeys (patient_id) WHERE patient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS journeys_owner_idx     ON public.journeys (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS journeys_open_sla_idx  ON public.journeys (sla_due_at) WHERE status = 'active' AND sla_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS journeys_kind_status_idx ON public.journeys (kind, status);

ALTER TABLE public.journeys ENABLE ROW LEVEL SECURITY;

-- updated_at trigger
DROP TRIGGER IF EXISTS journeys_updated_at ON public.journeys;
CREATE TRIGGER journeys_updated_at
  BEFORE UPDATE ON public.journeys
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Validation trigger (replaces a CHECK so completed_at logic is allowed to evolve)
CREATE OR REPLACE FUNCTION public.tg_journeys_validate()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status NOT IN ('active','paused','completed','cancelled') THEN
    RAISE EXCEPTION 'invalid journey status: %', NEW.status;
  END IF;
  IF NEW.subject_kind NOT IN ('patient','lead','case_request') THEN
    RAISE EXCEPTION 'invalid subject_kind: %', NEW.subject_kind;
  END IF;
  IF NEW.kind NOT IN ('aligner_case','clinic_case','lead_to_consult','lab_order') THEN
    RAISE EXCEPTION 'invalid journey kind: %', NEW.kind;
  END IF;
  -- completed_at must only be set when status terminal
  IF NEW.completed_at IS NOT NULL AND NEW.status NOT IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'completed_at requires terminal status';
  END IF;
  -- For patient subjects, denormalised patient_id must match
  IF NEW.subject_kind = 'patient' AND (NEW.patient_id IS NULL OR NEW.patient_id <> NEW.subject_id) THEN
    NEW.patient_id := NEW.subject_id;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS journeys_validate ON public.journeys;
CREATE TRIGGER journeys_validate
  BEFORE INSERT OR UPDATE ON public.journeys
  FOR EACH ROW EXECUTE FUNCTION public.tg_journeys_validate();

CREATE POLICY journeys_select ON public.journeys
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR owner_user_id = auth.uid()
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
    OR (subject_kind = 'lead' AND (
          public.has_role(auth.uid(), 'sales')
          OR public.has_role(auth.uid(), 'coordinator')
          OR public.has_role(auth.uid(), 'customer_agent')))
  );

CREATE POLICY journeys_insert ON public.journeys
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid() AND (
      public.has_role(auth.uid(), 'admin')
      OR (subject_kind = 'patient' AND public.can_access_patient(auth.uid(), subject_id))
      OR (subject_kind = 'case_request' AND public.can_access_entity(auth.uid(), 'case_request', subject_id))
      OR (subject_kind = 'lead' AND (
            public.has_role(auth.uid(), 'sales')
            OR public.has_role(auth.uid(), 'coordinator')
            OR public.has_role(auth.uid(), 'customer_agent')))
    )
  );

CREATE POLICY journeys_update ON public.journeys
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR owner_user_id = auth.uid()
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  );

CREATE POLICY journeys_delete ON public.journeys
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- ------------------------------------------------------------
-- 3. journey_steps: discrete actions inside a journey
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journey_steps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id    uuid NOT NULL REFERENCES public.journeys(id) ON DELETE CASCADE,
  seq           integer NOT NULL DEFAULT 0,
  title         text NOT NULL,
  description   text,
  status        text NOT NULL DEFAULT 'pending', -- 'pending' | 'in_progress' | 'done' | 'skipped' | 'blocked'
  assigned_to   uuid,
  due_at        timestamptz,
  completed_at  timestamptz,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS journey_steps_journey_idx ON public.journey_steps (journey_id, seq);
CREATE INDEX IF NOT EXISTS journey_steps_assignee_open_idx
  ON public.journey_steps (assigned_to, status)
  WHERE status IN ('pending','in_progress','blocked');
CREATE INDEX IF NOT EXISTS journey_steps_due_idx
  ON public.journey_steps (due_at)
  WHERE due_at IS NOT NULL AND status IN ('pending','in_progress');

ALTER TABLE public.journey_steps ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS journey_steps_updated_at ON public.journey_steps;
CREATE TRIGGER journey_steps_updated_at
  BEFORE UPDATE ON public.journey_steps
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Steps inherit access from the parent journey (no can_access_patient recursion)
CREATE POLICY journey_steps_select ON public.journey_steps
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR assigned_to = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.journeys j
      WHERE j.id = journey_steps.journey_id
        AND (
          j.owner_user_id = auth.uid()
          OR (j.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), j.patient_id))
          OR (j.subject_kind = 'lead' AND (
                public.has_role(auth.uid(), 'sales')
                OR public.has_role(auth.uid(), 'coordinator')
                OR public.has_role(auth.uid(), 'customer_agent')))
        )
    )
  );

CREATE POLICY journey_steps_insert ON public.journey_steps
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.journeys j
      WHERE j.id = journey_steps.journey_id
        AND (
          public.has_role(auth.uid(), 'admin')
          OR j.owner_user_id = auth.uid()
          OR (j.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), j.patient_id))
        )
    )
  );

CREATE POLICY journey_steps_update ON public.journey_steps
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR assigned_to = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.journeys j
      WHERE j.id = journey_steps.journey_id
        AND (j.owner_user_id = auth.uid()
             OR (j.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), j.patient_id)))
    )
  );

CREATE POLICY journey_steps_delete ON public.journey_steps
  FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.journeys j
      WHERE j.id = journey_steps.journey_id AND j.owner_user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 4. get_my_inbox(): unified next-actions feed
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_inbox(_limit integer DEFAULT 100)
RETURNS TABLE (
  source        text,        -- 'journey_step' | 'task' | 'agent_alert' | 'overdue_invoice' | 'overdue_aligner'
  ref_id        text,
  patient_id    uuid,
  title         text,
  detail        text,
  due_at        timestamptz,
  severity      text,        -- 'info' | 'warning' | 'critical'
  link          text,
  created_at    timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;

  RETURN QUERY
  -- A. open journey steps assigned/owned by me
  SELECT 'journey_step'::text,
         js.id::text,
         j.patient_id,
         js.title,
         COALESCE(js.description, j.goal),
         js.due_at,
         CASE
           WHEN js.due_at IS NOT NULL AND js.due_at < now() THEN 'critical'
           WHEN js.status = 'blocked' THEN 'warning'
           ELSE 'info'
         END,
         CASE
           WHEN j.patient_id IS NOT NULL THEN '/patient/' || j.patient_id::text
           ELSE '/inbox'
         END,
         js.created_at
  FROM public.journey_steps js
  JOIN public.journeys j ON j.id = js.journey_id
  WHERE js.status IN ('pending','in_progress','blocked')
    AND (js.assigned_to = _uid OR j.owner_user_id = _uid)

  UNION ALL
  -- B. tasks assigned to me
  SELECT 'task'::text,
         t.id::text,
         t.patient_id,
         t.title,
         t.description,
         (t.due_date)::timestamptz,
         CASE WHEN t.due_date IS NOT NULL AND t.due_date < current_date THEN 'critical' ELSE 'info' END,
         '/patient/' || t.patient_id::text,
         t.created_at
  FROM public.tasks t
  WHERE COALESCE(t.status,'pending') NOT IN ('completed','done','cancelled')
    AND (t.assigned_to = _uid OR t.created_by = _uid)

  UNION ALL
  -- C. unacknowledged agent_alerts in my role scope
  SELECT 'agent_alert'::text,
         a.id::text,
         NULL::uuid,
         a.summary,
         a.alert_type,
         NULL::timestamptz,
         a.severity,
         '/admin/automation',
         a.created_at
  FROM public.agent_alerts a
  WHERE a.status = 'open'
    AND (
      public.has_role(_uid, 'admin')
      OR (a.role_scope IS NOT NULL AND public.has_role(_uid, a.role_scope))
      OR a.assignee_user_id = _uid
    )

  UNION ALL
  -- D. overdue invoices I can see
  SELECT 'overdue_invoice'::text,
         i.id::text,
         i.patient_id,
         'Overdue: ' || COALESCE(i.invoice_number, i.display_id, i.id::text),
         'Balance: ' || COALESCE(i.balance_due, 0)::text,
         (i.due_date)::timestamptz,
         'warning',
         '/billing',
         i.created_at
  FROM public.invoices i
  WHERE COALESCE(i.is_deleted,false) = false
    AND i.status <> 'paid'
    AND i.due_date < current_date
    AND COALESCE(i.balance_due, 0) > 0
    AND (
      public.has_role(_uid, 'admin')
      OR public.has_role(_uid, 'accounts')
      OR (i.patient_id IS NOT NULL AND public.can_access_patient(_uid, i.patient_id))
    )

  UNION ALL
  -- E. overdue aligner stages on patients I can see
  SELECT 'overdue_aligner'::text,
         ac.id::text,
         t.patient_id,
         'Aligner #' || ac.aligner_number || ' overdue',
         'Due ' || ac.due_date::text,
         (ac.due_date)::timestamptz,
         'warning',
         '/patient/' || t.patient_id::text,
         ac.created_at
  FROM public.aligner_changes ac
  JOIN public.aligner_treatments t ON t.id = ac.treatment_id
  WHERE ac.confirmed_at IS NULL
    AND ac.due_date < current_date
    AND t.status = 'active'
    AND public.can_access_patient(_uid, t.patient_id)

  ORDER BY
    -- critical first, then earliest due/created
    CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
    COALESCE(due_at, created_at) ASC
  LIMIT GREATEST(_limit, 1);
END $$;

GRANT EXECUTE ON FUNCTION public.get_my_inbox(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_entity(uuid, text, uuid) TO authenticated;

-- ------------------------------------------------------------
-- 5. Realtime: enable for journeys & journey_steps
-- ------------------------------------------------------------
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.journeys;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.journey_steps;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.entity_links;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
