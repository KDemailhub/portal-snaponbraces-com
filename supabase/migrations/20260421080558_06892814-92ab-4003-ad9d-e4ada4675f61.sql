-- Single-round-trip aggregator for the Command Hub projection.
-- Returns all role-relevant counts in one query, respecting RLS via SECURITY INVOKER.
CREATE OR REPLACE FUNCTION public.dashboard_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  _today date := current_date;
  _tomorrow date := current_date + 1;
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
    )
  ) INTO _result;
  RETURN _result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.dashboard_counts() TO authenticated;