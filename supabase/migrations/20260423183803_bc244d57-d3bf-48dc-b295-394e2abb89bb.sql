-- Polish v2: cleanup duplicates, normalise conditions, harden security, expand RBAC

-- 1. Remove duplicate reactions (keep descriptive ones)
DELETE FROM public.event_reactions WHERE name IN (
  'notify_dispatch_ready','notify_dispatched',
  'reminder_appointment','low_stock_alert','patient_timeline_paid'
);

-- 2. Remove inactive duplicate publish handler
DELETE FROM public.event_reactions
 WHERE event_type='treatment_plan.publish' AND name='create_production_job';

-- 3. Normalise condition keys to payload.* form for consistency
UPDATE public.event_reactions SET condition='{"payload.new_stage":"ready_dispatch"}'::jsonb
 WHERE name='notify_dispatch';
UPDATE public.event_reactions SET condition='{"payload.new_stage":"dispatched"}'::jsonb
 WHERE name='notify_patient_doctor_dispatched';
UPDATE public.event_reactions SET condition='{"payload.new_stage":"qc"}'::jsonb
 WHERE name='notify_qc';
UPDATE public.event_reactions SET condition='{"payload.new_stage":"delivered"}'::jsonb
 WHERE name='mark_plan_complete';

-- 4. Fix mutable search_path on emit functions (linter hardening)
ALTER FUNCTION public.emit_job_stage_changed() SET search_path=public;
ALTER FUNCTION public.emit_invoice_paid() SET search_path=public;
ALTER FUNCTION public.emit_appointment_confirmed() SET search_path=public;
ALTER FUNCTION public.emit_inventory_low_stock() SET search_path=public;

-- 5. Reset next_attempt_at on claim so failed re-claims schedule properly
CREATE OR REPLACE FUNCTION public.claim_pending_events(_limit int DEFAULT 50)
  RETURNS SETOF public.domain_events
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path=public
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.domain_events
     WHERE status IN ('pending','failed')
       AND (next_attempt_at IS NULL OR next_attempt_at <= now())
     ORDER BY occurred_at ASC
     LIMIT _limit
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.domain_events e
     SET status='processing', next_attempt_at=NULL
    FROM due
   WHERE e.id=due.id
  RETURNING e.*;
END
$$;

-- 6. Migrate orphan jobs to the locked stage set
UPDATE public.production_jobs SET current_stage='queued'
 WHERE current_stage NOT IN ('queued','in_progress','qc','ready_dispatch','dispatched','delivered')
   AND COALESCE(is_deleted,false)=false;

-- 7. RBAC: extend agent_alerts SELECT to receptionist + sales
DROP POLICY IF EXISTS "Staff read scoped agent_alerts" ON public.agent_alerts;
CREATE POLICY "Staff read scoped agent_alerts"
  ON public.agent_alerts FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(),'admin') OR
    (role_scope IS NOT NULL AND public.has_role(auth.uid(), role_scope)) OR
    (role_scope IS NULL AND (
      public.has_role(auth.uid(),'doctor') OR
      public.has_role(auth.uid(),'coordinator') OR
      public.has_role(auth.uid(),'clinical') OR
      public.has_role(auth.uid(),'production') OR
      public.has_role(auth.uid(),'dispatch') OR
      public.has_role(auth.uid(),'designer') OR
      public.has_role(auth.uid(),'customer_agent') OR
      public.has_role(auth.uid(),'accounts') OR
      public.has_role(auth.uid(),'receptionist') OR
      public.has_role(auth.uid(),'sales')
    ))
  );

-- 8. RBAC: extend inventory read to designer + sales
DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory_items;
CREATE POLICY "Staff read inventory"
  ON public.inventory_items FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(),'admin') OR
    public.has_role(auth.uid(),'production') OR
    public.has_role(auth.uid(),'coordinator') OR
    public.has_role(auth.uid(),'dispatch') OR
    public.has_role(auth.uid(),'accounts') OR
    public.has_role(auth.uid(),'designer') OR
    public.has_role(auth.uid(),'sales')
  );