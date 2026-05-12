CREATE OR REPLACE FUNCTION public.get_my_inbox(_limit integer DEFAULT 100)
 RETURNS TABLE(source text, ref_id text, patient_id uuid, title text, detail text, due_at timestamp with time zone, severity text, link text, created_at timestamp with time zone)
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
         inbox.due_at, inbox.severity, inbox.link, inbox.created_at
  FROM (
    SELECT 'journey_step'::text AS source,
           js.id::text AS ref_id, j.patient_id, js.title,
           COALESCE(js.description, j.goal) AS detail, js.due_at,
           CASE WHEN js.due_at IS NOT NULL AND js.due_at < now() THEN 'critical'
                WHEN js.status = 'blocked' THEN 'warning' ELSE 'info' END AS severity,
           CASE WHEN j.patient_id IS NOT NULL THEN '/patient/' || j.patient_id::text ELSE '/inbox' END AS link,
           js.created_at
    FROM public.journey_steps js JOIN public.journeys j ON j.id = js.journey_id
    WHERE js.status IN ('pending','in_progress','blocked')
      AND (js.assigned_to = _uid OR j.owner_user_id = _uid)

    UNION ALL
    SELECT 'task'::text, t.id::text, t.patient_id, t.title, t.description,
           (t.due_date)::timestamptz,
           CASE WHEN t.due_date IS NOT NULL AND t.due_date < current_date THEN 'critical' ELSE 'info' END,
           '/patient/' || t.patient_id::text, t.created_at
    FROM public.tasks t
    WHERE COALESCE(t.status,'pending') NOT IN ('completed','done','cancelled')
      AND (t.assigned_to = _uid OR t.created_by = _uid)

    UNION ALL
    SELECT 'agent_alert'::text, a.id::text, NULL::uuid, a.summary, a.alert_type,
           NULL::timestamptz, a.severity, '/admin/automation', a.created_at
    FROM public.agent_alerts a
    WHERE a.status = 'open'
      AND ( public.has_role(_uid, 'admin')
            OR (a.role_scope IS NOT NULL AND public.has_role(_uid, a.role_scope))
            OR a.assignee_user_id = _uid )

    UNION ALL
    SELECT 'overdue_invoice'::text, i.id::text, i.patient_id,
           'Overdue: ' || COALESCE(i.invoice_number, i.display_id, i.id::text),
           'Balance: ' || COALESCE(i.balance_due, 0)::text,
           (i.due_date)::timestamptz, 'warning', '/billing', i.created_at
    FROM public.invoices i
    WHERE COALESCE(i.is_deleted,false) = false
      AND i.status <> 'paid' AND i.due_date < current_date
      AND COALESCE(i.balance_due, 0) > 0
      AND ( public.has_role(_uid, 'admin')
            OR public.has_role(_uid, 'accounts')
            OR (i.patient_id IS NOT NULL AND public.can_access_patient(_uid, i.patient_id)) )

    UNION ALL
    SELECT 'overdue_aligner'::text, ac.id::text, t.patient_id,
           'Aligner #' || ac.aligner_number || ' overdue',
           'Due ' || ac.due_date::text,
           (ac.due_date)::timestamptz, 'warning',
           '/patient/' || t.patient_id::text, ac.created_at
    FROM public.aligner_changes ac
    JOIN public.aligner_treatments t ON t.id = ac.treatment_id
    WHERE ac.confirmed_at IS NULL
      AND ac.due_date < current_date AND t.status = 'active'
      AND public.can_access_patient(_uid, t.patient_id)

    UNION ALL
    -- F. pending appointment change requests on appointments I can act on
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
           '/appointments',
           cr.created_at
    FROM public.appointment_change_requests cr
    JOIN public.appointments ap ON ap.id = cr.appointment_id
    WHERE cr.status = 'pending'
      AND ( public.has_role(_uid, 'admin')
            OR public.has_role(_uid, 'coordinator')
            OR public.has_role(_uid, 'customer_agent')
            OR ap.provider_id = _uid
            OR (ap.patient_id IS NOT NULL AND public.can_access_patient(_uid, ap.patient_id)) )

    UNION ALL
    -- G. pending booking requests for links owned by me (or admin/coordinator)
    SELECT 'booking_request'::text,
           br.id::text,
           bl.patient_id,
           'New booking request · ' || COALESCE(br.requester_name,'guest'),
           to_char(br.requested_start AT TIME ZONE 'UTC','DD Mon HH24:MI')
             || COALESCE(' · ' || NULLIF(br.notes,''), ''),
           br.requested_start,
           'info',
           '/appointments',
           br.created_at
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
END $function$;