-- Extend dashboard_counts with role-relevant aggregates.
-- SECURITY INVOKER (default) so RLS still scopes per-user.
CREATE OR REPLACE FUNCTION public.dashboard_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := current_date;
  _tomorrow date := current_date + 1;
  _month_start date := date_trunc('month', current_date)::date;
  _result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'open_alerts', (
      SELECT count(*) FROM public.agent_alerts WHERE status = 'open'
    ),
    'pending_findings', (
      SELECT count(*) FROM public.clinical_findings
      WHERE status = 'active' AND coalesce(is_deleted,false) = false
    ),
    'upcoming_appointments_24h', (
      SELECT count(*) FROM public.appointments
      WHERE appointment_date >= _today AND appointment_date <= _tomorrow
        AND status IN ('scheduled','confirmed')
        AND coalesce(is_deleted,false) = false
    ),
    'pending_consents', (
      SELECT count(*) FROM public.patient_consents
      WHERE status = 'draft' AND coalesce(is_deleted,false) = false
    ),
    'active_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE status <> 'completed' AND coalesce(is_deleted,false) = false
    ),
    'overdue_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE expected_ship_date < _today
        AND status <> 'completed'
        AND coalesce(is_deleted,false) = false
    ),
    'my_active_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE status <> 'completed'
        AND coalesce(is_deleted,false) = false
        AND (assigned_user_id = auth.uid() OR designer_user_id = auth.uid())
    ),
    'my_design_queue', (
      SELECT count(*) FROM public.production_jobs
      WHERE coalesce(is_deleted,false) = false
        AND status IN ('design','design_review','revision')
        AND designer_user_id = auth.uid()
    ),
    'ready_to_ship', (
      SELECT count(*) FROM public.production_jobs
      WHERE coalesce(is_deleted,false) = false
        AND status IN ('ready_to_ship','qc_passed')
    ),
    'overdue_invoices', (
      SELECT count(*) FROM public.invoices
      WHERE due_date < _today
        AND coalesce(balance_due, 0) > 0
        AND status <> 'paid'
        AND coalesce(is_deleted,false) = false
    ),
    'draft_invoices', (
      SELECT count(*) FROM public.invoices
      WHERE status = 'draft' AND coalesce(is_deleted,false) = false
    ),
    'monthly_revenue', (
      SELECT coalesce(sum(amount), 0)::numeric FROM public.receipts
      WHERE payment_date >= _month_start
    ),
    'open_booking_requests', (
      SELECT count(*) FROM public.appointment_requests
      WHERE status = 'pending'
    ),
    'inbox_items', (
      SELECT count(*) FROM public.journey_steps js
      WHERE js.status IN ('pending','in_progress')
        AND (js.assignee_user_id = auth.uid() OR js.assignee_user_id IS NULL)
    )
  ) INTO _result;
  RETURN _result;
END;
$function$;