-- 1. search_path on email queue helpers
ALTER FUNCTION public.enqueue_email(text, jsonb) SET search_path = public, pgmq;
ALTER FUNCTION public.delete_email(text, bigint) SET search_path = public, pgmq;
ALTER FUNCTION public.move_to_dlq(text, text, bigint, jsonb) SET search_path = public, pgmq;
ALTER FUNCTION public.read_email_batch(text, integer, integer) SET search_path = public, pgmq;

-- 2. Normalise task vocabulary on 'pending' | 'in_progress' | 'completed'
UPDATE public.tasks SET status = 'pending' WHERE status = 'todo';

CREATE OR REPLACE FUNCTION public.ensure_auto_task(_patient_id uuid, _title text, _description text, _created_by uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _patient_id IS NULL OR _created_by IS NULL THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.tasks
    WHERE patient_id = _patient_id AND title = _title AND COALESCE(status, '') <> 'completed'
  ) THEN RETURN; END IF;

  INSERT INTO public.tasks (patient_id, title, description, status, created_by)
  VALUES (_patient_id, _title, _description, 'pending', _created_by);
END;
$function$;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (status IS NULL OR status IN ('pending','in_progress','completed'));

-- 3. Analytics: exclude estimates from revenue, fix plan approval status
CREATE OR REPLACE FUNCTION public.analytics_summary(_range_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  _start  date := current_date - greatest(coalesce(_range_days, 30), 1);
  _today  date := current_date;
  _result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'range_days', _range_days,
    'generated_at', now(),
    'financial', jsonb_build_object(
      'revenue_total', COALESCE((
        SELECT sum(amount_usd) FROM public.invoices
        WHERE created_at::date >= _start AND coalesce(is_deleted,false) = false
          AND status <> 'draft' AND coalesce(type,'standard') <> 'estimate'
      ), 0),
      'balance_due_total', COALESCE((
        SELECT sum(coalesce(balance_due, 0)) FROM public.invoices
        WHERE coalesce(is_deleted,false) = false AND status <> 'draft' AND status <> 'paid'
          AND coalesce(type,'standard') <> 'estimate'
      ), 0),
      'overdue_invoices', COALESCE((
        SELECT count(*) FROM public.invoices
        WHERE due_date < _today AND coalesce(balance_due,0) > 0
          AND status <> 'paid' AND coalesce(is_deleted,false) = false
          AND coalesce(type,'standard') <> 'estimate'
      ), 0),
      'paid_invoices', COALESCE((
        SELECT count(*) FROM public.invoices
        WHERE status = 'paid' AND created_at::date >= _start
          AND coalesce(is_deleted,false) = false
          AND coalesce(type,'standard') <> 'estimate'
      ), 0),
      'expenses_total', COALESCE((
        SELECT sum(amount) FROM public.expenses
        WHERE created_at::date >= _start AND coalesce(is_deleted,false) = false
      ), 0),
      'revenue_by_day', COALESCE((
        SELECT jsonb_agg(row_to_json(t) ORDER BY t.day)
        FROM (
          SELECT to_char(created_at::date, 'YYYY-MM-DD') AS day,
                 sum(amount_usd) AS revenue
          FROM public.invoices
          WHERE created_at::date >= _start
            AND coalesce(is_deleted,false) = false AND status <> 'draft'
            AND coalesce(type,'standard') <> 'estimate'
          GROUP BY 1
        ) t
      ), '[]'::jsonb),
      'expenses_by_category', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT coalesce(category, 'uncategorised') AS category,
                 sum(amount) AS total, count(*) AS n
          FROM public.expenses
          WHERE created_at::date >= _start AND coalesce(is_deleted,false) = false
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8
        ) t
      ), '[]'::jsonb),
      'top_clinics', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT coalesce(p.clinic_name, '—') AS clinic,
                 sum(i.amount_usd) AS revenue, count(*) AS invoices
          FROM public.invoices i
          LEFT JOIN public.patients p ON p.id = i.patient_id
          WHERE i.created_at::date >= _start
            AND coalesce(i.is_deleted,false) = false AND i.status <> 'draft'
            AND coalesce(i.type,'standard') <> 'estimate'
          GROUP BY 1 ORDER BY 2 DESC LIMIT 5
        ) t
      ), '[]'::jsonb)
    ),
    'clinical', jsonb_build_object(
      'active_patients', COALESCE((
        SELECT count(*) FROM public.patients
        WHERE archived_at IS NULL AND updated_at::date >= _start
      ), 0),
      'findings_total', COALESCE((
        SELECT count(*) FROM public.clinical_findings
        WHERE created_at::date >= _start AND coalesce(is_deleted,false) = false
      ), 0),
      'findings_by_severity', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT coalesce(severity,'unspecified') AS severity, count(*) AS n
          FROM public.clinical_findings
          WHERE created_at::date >= _start AND coalesce(is_deleted,false) = false
          GROUP BY 1 ORDER BY 2 DESC
        ) t
      ), '[]'::jsonb),
      'plan_approvals', COALESCE((
        SELECT count(*) FROM public.treatment_plans
        WHERE updated_at::date >= _start AND status IN ('published','completed')
          AND coalesce(is_deleted,false) = false
      ), 0),
      'consents_pending', COALESCE((
        SELECT count(*) FROM public.patient_consents
        WHERE status = 'draft' AND coalesce(is_deleted,false) = false
      ), 0)
    ),
    'production', jsonb_build_object(
      'jobs_active', COALESCE((
        SELECT count(*) FROM public.production_jobs
        WHERE status <> 'completed' AND coalesce(is_deleted,false) = false
      ), 0),
      'jobs_overdue', COALESCE((
        SELECT count(*) FROM public.production_jobs
        WHERE expected_ship_date < _today AND status <> 'completed'
          AND coalesce(is_deleted,false) = false
      ), 0),
      'jobs_completed', COALESCE((
        SELECT count(*) FROM public.production_jobs
        WHERE status = 'completed' AND updated_at::date >= _start
          AND coalesce(is_deleted,false) = false
      ), 0),
      'pipeline_by_stage', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT coalesce(current_stage,'unassigned') AS stage, count(*) AS n
          FROM public.production_jobs
          WHERE coalesce(is_deleted,false) = false AND status <> 'completed'
          GROUP BY 1 ORDER BY 2 DESC
        ) t
      ), '[]'::jsonb),
      'designer_workload', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT coalesce(pr.display_name, pr.email, 'Unassigned') AS designer,
                 count(*) AS jobs
          FROM public.production_jobs pj
          LEFT JOIN public.profiles pr ON pr.user_id = pj.assigned_designer
          WHERE pj.status <> 'completed' AND coalesce(pj.is_deleted,false) = false
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8
        ) t
      ), '[]'::jsonb)
    ),
    'aligners', jsonb_build_object(
      'treatments_total', COALESCE((
        SELECT count(*) FROM public.aligner_treatments WHERE status <> 'superseded'
      ), 0),
      'by_status', COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
          SELECT status, count(*) AS n FROM public.aligner_treatments
          WHERE status <> 'superseded' GROUP BY 1 ORDER BY 2 DESC
        ) t
      ), '[]'::jsonb),
      'overdue_stages', COALESCE((
        SELECT count(*) FROM public.aligner_changes ac
        JOIN public.aligner_treatments t ON t.id = ac.treatment_id
        WHERE ac.confirmed_at IS NULL AND ac.due_date < _today
          AND t.status = 'active'
      ), 0),
      'on_time_pct', COALESCE((
        SELECT CASE WHEN count(*) = 0 THEN 0
               ELSE round(100.0 * sum(CASE WHEN confirmed_at::date <= due_date THEN 1 ELSE 0 END) / count(*), 1)
               END
        FROM public.aligner_changes
        WHERE confirmed_at IS NOT NULL AND confirmed_at::date >= _start
      ), 0)
    ),
    'operations', jsonb_build_object(
      'appointments_today', COALESCE((
        SELECT count(*) FROM public.appointments
        WHERE appointment_date = _today AND coalesce(is_deleted,false) = false
          AND status NOT IN ('cancelled','rejected')
      ), 0),
      'appointments_week', COALESCE((
        SELECT count(*) FROM public.appointments
        WHERE appointment_date >= _today AND appointment_date <= _today + 7
          AND coalesce(is_deleted,false) = false AND status NOT IN ('cancelled','rejected')
      ), 0),
      'no_show_rate', COALESCE((
        SELECT CASE WHEN count(*) = 0 THEN 0
               ELSE round(100.0 * sum(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) / count(*), 1)
               END
        FROM public.appointments
        WHERE appointment_date >= _start AND appointment_date <= _today
          AND coalesce(is_deleted,false) = false
      ), 0),
      'dispatch_pending', COALESCE((
        SELECT count(*) FROM public.production_jobs
        WHERE status = 'dispatch_ready' AND coalesce(is_deleted,false) = false
      ), 0)
    )
  ) INTO _result;
  RETURN _result;
END;
$function$;