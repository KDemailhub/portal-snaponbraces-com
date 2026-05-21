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
           CASE WHEN t.patient_id IS NOT NULL THEN '/patient/' || t.patient_id::text ELSE '/inbox' END,
           t.created_at
    FROM public.tasks t
    WHERE t.status IN ('pending','in_progress')
      AND t.assigned_to = _uid

    UNION ALL
    SELECT 'agent_alert'::text, aa.id::text, NULL::uuid, aa.summary, NULL::text,
           aa.created_at,
           CASE aa.severity WHEN 'critical' THEN 'critical' WHEN 'warning' THEN 'warning' ELSE 'info' END,
           '/inbox',
           aa.created_at
    FROM public.agent_alerts aa
    WHERE aa.status = 'open'
      AND ( public.has_role(_uid,'admin')
            OR aa.assignee_user_id = _uid
            OR (aa.assignee_user_id IS NULL AND (aa.role_scope IS NULL OR public.has_role(_uid, aa.role_scope::app_role))) )

    UNION ALL
    SELECT 'aligner_overdue'::text, ac.id::text, t.patient_id,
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
           cr.created_at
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
END;
$function$;