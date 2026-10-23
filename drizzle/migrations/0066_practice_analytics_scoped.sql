CREATE OR REPLACE FUNCTION public.practice_analytics(_org uuid, _range_days integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _start timestamptz := now() - make_interval(days => greatest(coalesce(_range_days, 90), 1));
  _is_admin boolean;
  _org_role text;
  _scope text;
  _mine uuid[];
  _result jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  IF _org IS NULL THEN RAISE EXCEPTION 'organisation required' USING ERRCODE = '22023'; END IF;
  _is_admin := COALESCE(public.has_role(_uid, 'admin'), false);
  _org_role := public.org_role_of(_uid, _org);
  IF NOT _is_admin AND _org_role IS NULL THEN
    RAISE EXCEPTION 'not a member of this organisation' USING ERRCODE = '42501';
  END IF;
  -- Heads of the clinic (owner/admin) and platform admins see the whole clinic;
  -- everyone else sees only their own performance.
  _scope := CASE WHEN _is_admin OR _org_role IN ('owner','admin') THEN 'organisation' ELSE 'own' END;
  SELECT COALESCE(array_agg(entity_id), '{}') INTO _mine
    FROM public.entity_users WHERE user_id = _uid AND removed_at IS NULL;

  WITH rows AS (
    SELECT pr.id, pr.fee, pr.invoice_id, pr.procedure_name, pr.procedure_code,
           COALESCE(pr.completed_at, pr.created_at) AS done_at,
           pr.performed_by_entity_id, pr.provider_id
      FROM public.procedure_records pr
      JOIN public.patients p ON p.id = pr.patient_id
      JOIN public.settings_entities c ON c.id = p.clinic_id
     WHERE c.org_id = _org
       AND pr.is_deleted IS NOT TRUE
       AND p.archived_at IS NULL
       AND pr.completed_at IS NOT NULL
       AND pr.completed_at >= _start
       AND (_scope = 'organisation'
            OR pr.performed_by_entity_id = ANY(_mine)
            OR (pr.performed_by_entity_id IS NULL AND pr.provider_id = _uid))
  ), named AS (
    SELECT r.*,
           COALESCE(se.entity_name, pf.full_name, 'Unattributed') AS doctor_name,
           COALESCE(r.performed_by_entity_id::text, 'user:' || r.provider_id::text, 'none') AS doctor_key
      FROM rows r
      LEFT JOIN public.settings_entities se ON se.id = r.performed_by_entity_id
      LEFT JOIN public.profiles pf ON pf.id = r.provider_id
  ), commission AS (
    SELECT cc.party_entity_id, sum(cp.amount) AS earned
      FROM public.contribution_claims cc
      JOIN public.contribution_postings cp ON cp.claim_id = cc.id
     WHERE cc.org_id = _org AND cp.is_shadow IS NOT TRUE AND cp.posted_at >= _start
       AND (_scope = 'organisation' OR cc.party_entity_id = ANY(_mine))
     GROUP BY cc.party_entity_id
  )
  SELECT jsonb_build_object(
    'scope', _scope,
    'org_id', _org,
    'org_name', (SELECT name FROM public.organisations WHERE id = _org),
    'currency', (SELECT default_currency FROM public.organisations WHERE id = _org),
    'range_days', _range_days,
    'totals', jsonb_build_object(
      'procedures', (SELECT count(*) FROM named),
      'fees_total', COALESCE((SELECT sum(fee) FROM named), 0),
      'billed', COALESCE((SELECT sum(fee) FROM named WHERE invoice_id IS NOT NULL), 0),
      'unbilled', COALESCE((SELECT sum(fee) FROM named WHERE invoice_id IS NULL), 0),
      'commission_earned', COALESCE((SELECT sum(earned) FROM commission), 0)),
    'by_doctor', COALESCE((SELECT jsonb_agg(d ORDER BY (d->>'fees_total')::numeric DESC) FROM (
        SELECT jsonb_build_object('doctor', max(n.doctor_name), 'procedures', count(*),
               'fees_total', COALESCE(sum(n.fee),0),
               'billed', COALESCE(sum(n.fee) FILTER (WHERE n.invoice_id IS NOT NULL),0),
               'unbilled', COALESCE(sum(n.fee) FILTER (WHERE n.invoice_id IS NULL),0),
               'commission_earned', COALESCE(max(cm.earned),0)) AS d
          FROM named n LEFT JOIN commission cm ON cm.party_entity_id = n.performed_by_entity_id
         GROUP BY n.doctor_key) x), '[]'::jsonb),
    'by_service', COALESCE((SELECT jsonb_agg(s ORDER BY (s->>'fees_total')::numeric DESC) FROM (
        SELECT jsonb_build_object('service', COALESCE(procedure_name,'Unnamed'), 'code', procedure_code,
               'procedures', count(*), 'fees_total', COALESCE(sum(fee),0)) AS s
          FROM named GROUP BY procedure_name, procedure_code) y), '[]'::jsonb),
    'trend', COALESCE((SELECT jsonb_agg(t ORDER BY t->>'month') FROM (
        SELECT jsonb_build_object('month', to_char(date_trunc('month', done_at), 'YYYY-MM'),
               'procedures', count(*), 'fees_total', COALESCE(sum(fee),0)) AS t
          FROM named GROUP BY date_trunc('month', done_at)) z), '[]'::jsonb)
  ) INTO _result;
  RETURN _result;
END;
$function$;

REVOKE ALL ON FUNCTION public.practice_analytics(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.practice_analytics(uuid, integer) TO authenticated;