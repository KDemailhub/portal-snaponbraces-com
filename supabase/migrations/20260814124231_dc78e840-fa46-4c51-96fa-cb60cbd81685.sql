CREATE OR REPLACE FUNCTION public.notification_key_reconciliation()
RETURNS TABLE (
  event_type text,
  canonical text,
  has_template boolean,
  template_enabled boolean,
  rule_count integer,
  active_rule_count integer,
  emitted_count bigint,
  verdict text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH keys AS (
    SELECT t.event_type FROM public.notification_templates t
    UNION SELECT r.event_type FROM public.event_reactions r
    UNION SELECT d.event_type FROM public.domain_events d
    UNION SELECT a.alias FROM public.notification_event_aliases a
  ), agg AS (
    SELECT
      k.event_type,
      public.notification_canonical_event(k.event_type) AS canonical,
      EXISTS (SELECT 1 FROM public.notification_templates t WHERE t.event_type = k.event_type) AS has_template,
      EXISTS (SELECT 1 FROM public.notification_templates t
               WHERE t.event_type = k.event_type AND (t.is_inapp_enabled OR t.is_email_enabled)) AS template_enabled,
      (SELECT count(*)::int FROM public.event_reactions r WHERE r.event_type = k.event_type) AS rule_count,
      (SELECT count(*)::int FROM public.event_reactions r WHERE r.event_type = k.event_type AND r.is_active) AS active_rule_count,
      (SELECT count(*) FROM public.domain_events d WHERE d.event_type = k.event_type) AS emitted_count
    FROM keys k
  )
  SELECT a.event_type, a.canonical, a.has_template, a.template_enabled,
         a.rule_count, a.active_rule_count, a.emitted_count,
         CASE
           WHEN a.canonical <> a.event_type THEN 'alias -> ' || a.canonical
           WHEN a.emitted_count > 0 AND NOT a.has_template THEN 'event fires with no template'
           WHEN a.emitted_count > 0 AND NOT a.template_enabled THEN 'event fires, template disabled'
           WHEN a.emitted_count > 0 THEN 'ok'
           WHEN a.rule_count > 0 THEN 'rule with no server event recorded'
           ELSE 'no server event recorded (may be app-triggered)'
         END AS verdict
  FROM agg a
  ORDER BY a.event_type;
$$;

GRANT EXECUTE ON FUNCTION public.notification_key_reconciliation() TO authenticated, service_role;