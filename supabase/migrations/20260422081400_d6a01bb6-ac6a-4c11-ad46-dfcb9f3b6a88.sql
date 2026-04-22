-- A. Tighten RLS on agent_alerts: remove the IS NULL escape hatch
DROP POLICY IF EXISTS "Staff read scoped agent_alerts" ON public.agent_alerts;
CREATE POLICY "Staff read scoped agent_alerts"
ON public.agent_alerts
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR (role_scope IS NOT NULL AND public.has_role(auth.uid(), role_scope))
  OR (role_scope IS NULL AND (
        public.has_role(auth.uid(), 'admin')
     OR public.has_role(auth.uid(), 'doctor')
     OR public.has_role(auth.uid(), 'coordinator')
     OR public.has_role(auth.uid(), 'clinical')
     OR public.has_role(auth.uid(), 'production')
     OR public.has_role(auth.uid(), 'dispatch')
     OR public.has_role(auth.uid(), 'designer')
     OR public.has_role(auth.uid(), 'customer_agent')
     OR public.has_role(auth.uid(), 'accounts')
  ))
);

-- A. Tighten assets RLS: case_id IS NULL only readable by staff (not patients)
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname='public' AND tablename='assets' AND cmd='SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.assets', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Read assets (scoped)"
ON public.assets
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
  OR (case_id IS NULL AND (
        public.has_role(auth.uid(), 'coordinator')
     OR public.has_role(auth.uid(), 'doctor')
     OR public.has_role(auth.uid(), 'clinical')
     OR public.has_role(auth.uid(), 'production')
     OR public.has_role(auth.uid(), 'dispatch')
     OR public.has_role(auth.uid(), 'designer')
     OR public.has_role(auth.uid(), 'customer_agent')
     OR public.has_role(auth.uid(), 'accounts')
  ))
);

-- C. Auto-archive trigger for audit_logs (>90 days)
-- The function already exists; attach it to fire on insert (lightweight, runs once per insert).
DROP TRIGGER IF EXISTS trg_auto_archive_audit_logs ON public.audit_logs;
CREATE TRIGGER trg_auto_archive_audit_logs
AFTER INSERT ON public.audit_logs
FOR EACH STATEMENT
EXECUTE FUNCTION public.auto_archive_audit_logs();