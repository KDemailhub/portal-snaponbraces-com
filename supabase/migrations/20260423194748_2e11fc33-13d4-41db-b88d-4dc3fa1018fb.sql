-- ============================================================================
-- AUDIT ROUND 4 — Event bus dead-code & missing emitters
-- ============================================================================

-- 1) Reaction name mismatch: trigger emits 'treatment_plan.approved' (past tense)
--    but reaction is registered for 'treatment_plan.approve'. Realign.
UPDATE public.event_reactions
   SET event_type = 'treatment_plan.approved', updated_at = now()
 WHERE name = 'create_production_job'
   AND event_type = 'treatment_plan.approve';

-- 2) Invoice overdue emitter (scheduled). Marks past-due unpaid invoices and
--    emits invoice.overdue once per invoice. Idempotent via status check.
CREATE OR REPLACE FUNCTION public.emit_overdue_invoices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  v_row record;
BEGIN
  FOR v_row IN
    SELECT id, patient_id, display_id, due_date, balance_due, amount_usd
      FROM public.invoices
     WHERE COALESCE(is_deleted,false) = false
       AND status IN ('sent','partially_paid')
       AND due_date IS NOT NULL
       AND due_date < CURRENT_DATE
  LOOP
    -- Flip status (idempotent: status check above prevents re-firing)
    UPDATE public.invoices SET status = 'overdue', updated_at = now()
     WHERE id = v_row.id;
    PERFORM public.emit_event(
      'invoice.overdue','invoice', v_row.id, v_row.patient_id,
      jsonb_build_object('display_id', v_row.display_id,
                         'due_date', v_row.due_date,
                         'balance_due', COALESCE(v_row.balance_due, v_row.amount_usd)),
      NULL
    );
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$function$;

-- 3) Production capacity overload emitter. Fires once per day per overload spike.
--    Threshold of 50 active (non-delivered, non-deleted) jobs is the default.
CREATE OR REPLACE FUNCTION public.emit_capacity_overload(p_threshold integer DEFAULT 50)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_active integer;
  v_recent integer;
BEGIN
  SELECT COUNT(*) INTO v_active
    FROM public.production_jobs
   WHERE COALESCE(is_deleted,false) = false
     AND COALESCE(current_stage,'queued') NOT IN ('delivered');
  IF v_active < p_threshold THEN RETURN 0; END IF;

  -- Suppress repeat firings within the last 6 hours
  SELECT COUNT(*) INTO v_recent
    FROM public.domain_events
   WHERE event_type = 'production.capacity_overload'
     AND occurred_at > now() - interval '6 hours';
  IF v_recent > 0 THEN RETURN 0; END IF;

  PERFORM public.emit_event(
    'production.capacity_overload','production', gen_random_uuid(), NULL,
    jsonb_build_object('active_jobs', v_active, 'threshold', p_threshold),
    NULL
  );
  RETURN v_active;
END;
$function$;

-- 4) Schedule both with pg_cron (every 30 min). Safe to re-create.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.unschedule('emit_overdue_invoices_30m');
  END IF;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.unschedule('emit_capacity_overload_30m');
  END IF;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.schedule(
      'emit_overdue_invoices_30m', '*/30 * * * *',
      $cron$ SELECT public.emit_overdue_invoices(); $cron$
    );
    PERFORM cron.schedule(
      'emit_capacity_overload_30m', '*/30 * * * *',
      $cron$ SELECT public.emit_capacity_overload(50); $cron$
    );
  END IF;
END $$;