-- 1. Delegation record -------------------------------------------------------
CREATE TABLE public.delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('task','treatment_plan','phase')),
  entity_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  assigned_to uuid NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','done','declined','superseded')),
  note text,
  due_at timestamptz,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delegations_to_status_idx ON public.delegations (assigned_to, status);
CREATE INDEX delegations_by_status_idx ON public.delegations (assigned_by, status);
CREATE INDEX delegations_entity_idx ON public.delegations (entity_type, entity_id);

GRANT SELECT, INSERT, UPDATE ON public.delegations TO authenticated;
GRANT ALL ON public.delegations TO service_role;
ALTER TABLE public.delegations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "delegations_select" ON public.delegations FOR SELECT TO authenticated
USING (
  assigned_by = auth.uid()
  OR assigned_to = auth.uid()
  OR public.can_access_patient(auth.uid(), patient_id)
);

CREATE POLICY "delegations_insert" ON public.delegations FOR INSERT TO authenticated
WITH CHECK (
  assigned_by = auth.uid()
  AND public.can_access_patient(auth.uid(), patient_id)
);

CREATE POLICY "delegations_update" ON public.delegations FOR UPDATE TO authenticated
USING (assigned_by = auth.uid() OR assigned_to = auth.uid())
WITH CHECK (assigned_by = auth.uid() OR assigned_to = auth.uid());

CREATE TRIGGER delegations_touch
BEFORE UPDATE ON public.delegations
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Refusal: assignment never grants access ---------------------------------
CREATE OR REPLACE FUNCTION public.delegations_enforce_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_access_patient(NEW.assigned_by, NEW.patient_id) THEN
    RAISE EXCEPTION 'Refused: you cannot see this project, so you cannot hand its work to anyone.';
  END IF;
  IF NOT public.can_access_patient(NEW.assigned_to, NEW.patient_id) THEN
    RAISE EXCEPTION 'Refused: that person cannot see this project. Give them access to the project first — handing work over does not grant access.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER delegations_enforce_access_trg
BEFORE INSERT OR UPDATE OF assigned_to, patient_id ON public.delegations
FOR EACH ROW EXECUTE FUNCTION public.delegations_enforce_access();

-- 3. Append-only history ------------------------------------------------------
CREATE TABLE public.delegation_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delegation_id uuid NOT NULL REFERENCES public.delegations(id) ON DELETE CASCADE,
  changed_by uuid,
  from_status text,
  to_status text,
  from_assignee uuid,
  to_assignee uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delegation_history_delegation_idx ON public.delegation_history (delegation_id, created_at DESC);

GRANT SELECT ON public.delegation_history TO authenticated;
GRANT ALL ON public.delegation_history TO service_role;
ALTER TABLE public.delegation_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "delegation_history_select" ON public.delegation_history FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.delegations d
  WHERE d.id = delegation_history.delegation_id
    AND (d.assigned_by = auth.uid() OR d.assigned_to = auth.uid()
         OR public.can_access_patient(auth.uid(), d.patient_id))
));

CREATE OR REPLACE FUNCTION public.delegations_write_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.delegation_history (delegation_id, changed_by, from_status, to_status, to_assignee, note)
    VALUES (NEW.id, auth.uid(), NULL, NEW.status, NEW.assigned_to, NEW.note);
  ELSE
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
      INSERT INTO public.delegation_history (delegation_id, changed_by, from_status, to_status, from_assignee, to_assignee, note)
      VALUES (NEW.id, auth.uid(), OLD.status, NEW.status, OLD.assigned_to, NEW.assigned_to, NEW.decision_note);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER delegations_history_trg
AFTER INSERT OR UPDATE ON public.delegations
FOR EACH ROW EXECUTE FUNCTION public.delegations_write_history();

-- 4. Permission grid switch ---------------------------------------------------
INSERT INTO public.permissions (module, action, description)
SELECT 'delegation', 'assign', 'Hand work to others (tasks, plans, phases)'
WHERE NOT EXISTS (
  SELECT 1 FROM public.permissions WHERE module = 'delegation' AND action = 'assign'
);

INSERT INTO public.role_permissions (role, permission_id)
SELECT r.role, p.id
FROM public.permissions p
CROSS JOIN (VALUES ('coordinator'), ('doctor')) AS r(role)
WHERE p.module = 'delegation' AND p.action = 'assign'
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp WHERE rp.role = r.role AND rp.permission_id = p.id
  );

-- 5. Inbox: real alert links, direction, delegated-by-me ----------------------
DROP FUNCTION IF EXISTS public.get_my_inbox(integer);

CREATE FUNCTION public.get_my_inbox(_limit integer DEFAULT 100)
 RETURNS TABLE(source text, ref_id text, patient_id uuid, title text, detail text, due_at timestamp with time zone, severity text, link text, created_at timestamp with time zone, mine_as text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;

  RETURN QUERY
  SELECT inbox.source, inbox.ref_id, inbox.patient_id, inbox.title, inbox.detail,
         inbox.due_at, inbox.severity, inbox.link, inbox.created_at, inbox.mine_as
  FROM (
    SELECT 'journey_step'::text AS source,
           js.id::text AS ref_id, j.patient_id, js.title,
           COALESCE(js.description, j.goal) AS detail, js.due_at,
           CASE WHEN js.due_at IS NOT NULL AND js.due_at < now() THEN 'critical'
                WHEN js.status = 'blocked' THEN 'warning' ELSE 'info' END AS severity,
           CASE WHEN j.patient_id IS NOT NULL THEN '/patient/' || j.patient_id::text ELSE '/inbox' END AS link,
           js.created_at,
           CASE WHEN js.assigned_to = _uid THEN 'assigned' ELSE 'delegated_by_me' END AS mine_as
    FROM public.journey_steps js JOIN public.journeys j ON j.id = js.journey_id
    WHERE js.status IN ('pending','in_progress','blocked')
      AND (js.assigned_to = _uid OR j.owner_user_id = _uid)

    UNION ALL
    SELECT 'task'::text, t.id::text, t.patient_id, t.title, t.description,
           (t.due_date)::timestamptz,
           CASE WHEN t.due_date IS NOT NULL AND t.due_date < current_date THEN 'critical' ELSE 'info' END,
           CASE WHEN t.patient_id IS NOT NULL THEN '/patient/' || t.patient_id::text ELSE '/inbox' END,
           t.created_at,
           'assigned'::text
    FROM public.tasks t
    WHERE t.status IN ('pending','in_progress')
      AND t.assigned_to = _uid

    UNION ALL
    SELECT 'task'::text, t.id::text, t.patient_id, t.title, t.description,
           (t.due_date)::timestamptz,
           CASE WHEN t.due_date IS NOT NULL AND t.due_date < current_date THEN 'warning' ELSE 'info' END,
           CASE WHEN t.patient_id IS NOT NULL THEN '/patient/' || t.patient_id::text ELSE '/inbox' END,
           t.created_at,
           'delegated_by_me'::text
    FROM public.tasks t
    WHERE t.status IN ('pending','in_progress')
      AND t.created_by = _uid
      AND t.assigned_to IS NOT NULL
      AND t.assigned_to <> _uid

    UNION ALL
    SELECT 'delegation'::text, d.id::text, d.patient_id,
           CASE d.entity_type WHEN 'treatment_plan' THEN 'Plan handed over'
                              WHEN 'phase' THEN 'Phase handed over'
                              ELSE 'Task handed over' END,
           COALESCE(d.note, 'Status: ' || d.status),
           d.due_at,
           CASE WHEN d.status = 'declined' THEN 'warning'
                WHEN d.due_at IS NOT NULL AND d.due_at < now() THEN 'critical' ELSE 'info' END,
           CASE d.entity_type
             WHEN 'treatment_plan' THEN '/plan/' || d.entity_id::text
             ELSE '/patient/' || d.patient_id::text END,
           d.created_at,
           CASE WHEN d.assigned_to = _uid THEN 'assigned' ELSE 'delegated_by_me' END
    FROM public.delegations d
    WHERE d.status IN ('open','accepted','declined')
      AND (d.assigned_to = _uid OR d.assigned_by = _uid)

    UNION ALL
    SELECT 'agent_alert'::text, aa.id::text,
           CASE WHEN aa.ref_table = 'patients' THEN aa.ref_id::uuid ELSE NULL::uuid END,
           aa.summary, NULL::text,
           aa.created_at,
           CASE aa.severity WHEN 'critical' THEN 'critical' WHEN 'warning' THEN 'warning' ELSE 'info' END,
           CASE
             WHEN aa.ref_id IS NULL THEN '/inbox'
             WHEN aa.ref_table = 'patients' THEN '/patient/' || aa.ref_id
             WHEN aa.ref_table = 'treatment_plans' THEN '/plan/' || aa.ref_id
             WHEN aa.ref_table = 'invoices' THEN '/invoice/' || aa.ref_id
             WHEN aa.ref_table = 'production_jobs' THEN '/production/job/' || aa.ref_id
             WHEN aa.ref_table = 'case_requests' THEN '/case-submission/' || aa.ref_id
             WHEN aa.ref_table = 'appointments' THEN '/appointments'
             WHEN aa.ref_table = 'inventory_items' THEN '/inventory'
             ELSE '/inbox' END,
           aa.created_at,
           'assigned'::text
    FROM public.agent_alerts aa
    WHERE aa.status = 'open'
      AND ( public.has_role(_uid,'admin')
            OR aa.assignee_user_id = _uid
            OR (aa.assignee_user_id IS NULL AND (aa.role_scope IS NULL OR public.has_role(_uid, aa.role_scope))) )

    UNION ALL
    SELECT 'aligner_overdue'::text, ac.id::text, t.patient_id,
           'Aligner #' || ac.aligner_number || ' overdue',
           'Due ' || ac.due_date::text,
           (ac.due_date)::timestamptz, 'warning',
           '/patient/' || t.patient_id::text, ac.created_at, 'assigned'::text
    FROM public.aligner_changes ac
    JOIN public.aligner_treatments t ON t.id = ac.treatment_id
    WHERE ac.confirmed_at IS NULL
      AND ac.due_date < current_date AND t.status = 'active'
      AND public.can_access_patient(_uid, t.patient_id)

    UNION ALL
    SELECT 'appointment_change_request'::text,
           cr.id::text,
           ap.patient_id,
           CASE cr.request_type
             WHEN 'cancel' THEN 'Cancel requested · ' || to_char(ap.appointment_date,'DD Mon')
             ELSE 'Reschedule requested · ' || to_char(ap.appointment_date,'DD Mon')
           END,
           COALESCE(cr.reason, 'No reason provided'),
           cr.created_at,
           'warning',
           '/appointments?request_id=' || cr.id::text,
           cr.created_at,
           'assigned'::text
    FROM public.appointment_change_requests cr
    JOIN public.appointments ap ON ap.id = cr.appointment_id
    WHERE cr.status IN ('pending','counter_proposed','accepted_by_requester')
      AND ( public.has_role(_uid, 'admin')
            OR public.has_role(_uid, 'coordinator')
            OR public.has_role(_uid, 'customer_agent')
            OR ap.provider_id = _uid
            OR (ap.patient_id IS NOT NULL AND public.can_access_patient(_uid, ap.patient_id)) )

    UNION ALL
    SELECT 'booking_request'::text,
           br.id::text,
           bl.patient_id,
           'New booking request · ' || COALESCE(br.requester_name,'guest'),
           to_char(br.requested_start AT TIME ZONE 'UTC','DD Mon HH24:MI')
             || COALESCE(' · ' || NULLIF(br.notes,''), ''),
           br.requested_start,
           'info',
           '/appointments?booking_request_id=' || br.id::text,
           br.created_at,
           'assigned'::text
    FROM public.booking_requests br
    JOIN public.booking_links bl ON bl.id = br.link_id
    WHERE br.status = 'pending'
      AND ( public.has_role(_uid, 'admin')
            OR public.has_role(_uid, 'coordinator')
            OR public.has_role(_uid, 'customer_agent')
            OR bl.provider_user_id = _uid )
  ) inbox
  ORDER BY
    CASE inbox.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
    COALESCE(inbox.due_at, inbox.created_at) ASC
  LIMIT GREATEST(_limit, 1);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_inbox(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_inbox(integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_my_inbox(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_inbox(integer) TO service_role;