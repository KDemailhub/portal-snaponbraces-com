
-- Add severity to audit_logs
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS severity text DEFAULT 'normal';

-- Allow staff to read audit logs scoped to their domain
CREATE POLICY "Staff can read domain audit logs" ON audit_logs FOR SELECT
  TO authenticated
  USING (
    has_role(auth.uid(), 'production') AND target_type IN ('production_job', 'production_stage', 'shipment', 'inventory_item', 'inventory_transaction')
    OR has_role(auth.uid(), 'coordinator') AND target_type IN ('production_job', 'production_stage', 'shipment', 'case_request', 'patient')
    OR has_role(auth.uid(), 'dispatch') AND target_type IN ('shipment', 'production_job')
    OR has_role(auth.uid(), 'designer') AND target_type IN ('production_job', 'production_stage')
    OR has_role(auth.uid(), 'accounts') AND target_type IN ('invoice', 'receipt', 'expense')
    OR has_role(auth.uid(), 'customer_agent') AND target_type IN ('case_request', 'patient', 'production_job')
  );

-- Seed critical event notification template
INSERT INTO notification_templates (event_type, title_template, body_template, is_email_enabled)
VALUES ('critical_event', '⚠️ Critical: {{action}}', '{{user_name}} performed {{action}} on {{target_type}} "{{target_name}}". Reason: {{details}}', true)
ON CONFLICT DO NOTHING;

-- Auto-archive function for logs older than 90 days
CREATE OR REPLACE FUNCTION public.auto_archive_audit_logs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE audit_logs SET is_archived = true
  WHERE is_archived = false AND created_at < now() - interval '90 days';
  RETURN NEW;
END;
$$;

-- Trigger auto-archive on every insert (batched naturally)
CREATE TRIGGER trg_auto_archive_audit_logs
AFTER INSERT ON audit_logs
FOR EACH STATEMENT
EXECUTE FUNCTION public.auto_archive_audit_logs();
