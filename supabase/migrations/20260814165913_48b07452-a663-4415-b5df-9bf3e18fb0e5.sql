CREATE OR REPLACE FUNCTION public.dashboard_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $fn$
DECLARE
  _today date := current_date;
  _tomorrow date := current_date + 1;
  _month_start date := date_trunc('month', current_date)::date;
  _me uuid := auth.uid();
  _result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'open_alerts', (SELECT count(*) FROM public.agent_alerts WHERE status = 'open'),
    'pending_findings', (
      SELECT count(*) FROM public.clinical_findings
      WHERE status = 'active' AND coalesce(is_deleted,false) = false),
    'upcoming_appointments_24h', (
      SELECT count(*) FROM public.appointments
      WHERE appointment_date >= _today AND appointment_date <= _tomorrow
        AND status IN ('scheduled','confirmed')
        AND coalesce(is_deleted,false) = false),
    'pending_consents', (
      SELECT count(*) FROM public.patient_consents
      WHERE status = 'draft' AND coalesce(is_deleted,false) = false),
    'active_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE status NOT IN ('completed','cancelled') AND coalesce(is_deleted,false) = false),
    'overdue_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE expected_ship_date < _today
        AND status NOT IN ('completed','cancelled')
        AND coalesce(is_deleted,false) = false),
    'my_active_jobs', (
      SELECT count(*) FROM public.production_jobs
      WHERE status NOT IN ('completed','cancelled')
        AND coalesce(is_deleted,false) = false
        AND (assigned_technician = _me OR assigned_designer = _me)),
    'my_design_queue', (
      SELECT count(*) FROM public.production_jobs
      WHERE coalesce(is_deleted,false) = false
        AND coalesce(current_stage,'') IN ('design','design_review','design_approval','revision')
        AND assigned_designer = _me),
    'ready_to_ship', (
      SELECT count(*) FROM public.production_jobs
      WHERE coalesce(is_deleted,false) = false
        AND coalesce(current_stage,'') IN ('ready_to_ship','ready_for_dispatch','qc_passed')),
    'overdue_invoices', (
      SELECT count(*) FROM public.invoices
      WHERE due_date < _today
        AND coalesce(balance_due, 0) > 0
        AND status <> 'paid'
        AND coalesce(is_deleted,false) = false),
    'draft_invoices', (
      SELECT count(*) FROM public.invoices
      WHERE status = 'draft' AND coalesce(is_deleted,false) = false),
    'monthly_revenue', (
      SELECT coalesce(sum(amount), 0)::numeric FROM public.receipts
      WHERE payment_date >= _month_start),
    'open_booking_requests', (
      SELECT count(*) FROM public.booking_requests WHERE status = 'pending'),
    'inbox_items', (
      SELECT count(*) FROM public.journey_steps js
      WHERE js.status IN ('pending','in_progress')
        AND (js.assigned_to = _me OR js.assigned_to IS NULL))
  ) INTO _result;
  RETURN _result;
END;
$fn$;

REVOKE ALL ON FUNCTION public.dashboard_counts() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dashboard_counts() FROM anon;
GRANT EXECUTE ON FUNCTION public.dashboard_counts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_counts() TO service_role;