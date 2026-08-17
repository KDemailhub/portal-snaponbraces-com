CREATE OR REPLACE FUNCTION public.org_module_live_count(_org uuid, _module text)
RETURNS bigint
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_n bigint := 0;
BEGIN
  IF _org IS NULL OR _module IS NULL THEN RETURN 0; END IF;

  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE
     AND public.org_lead_of(auth.uid(), _org) IS NOT TRUE THEN
    RAISE EXCEPTION 'org_module_live_count: not permitted for this organisation';
  END IF;

  IF _module = 'production' THEN
    SELECT count(*) INTO v_n FROM public.production_jobs j
     WHERE COALESCE(j.is_deleted, false) = false
       AND j.status NOT IN ('completed','cancelled','delivered')
       AND j.patient_id IN (SELECT id FROM public.org_project_ids(_org));
  ELSIF _module = 'invoicing' THEN
    SELECT count(*) INTO v_n FROM public.invoices i
     WHERE COALESCE(i.is_deleted, false) = false
       AND i.status NOT IN ('paid','cancelled','rejected')
       AND i.patient_id IN (SELECT id FROM public.org_project_ids(_org));
  ELSIF _module = 'appointments' THEN
    SELECT count(*) INTO v_n FROM public.appointments a
     WHERE COALESCE(a.is_deleted, false) = false
       AND a.status NOT IN ('cancelled','completed','no_show')
       AND a.patient_id IN (SELECT id FROM public.org_project_ids(_org));
  ELSIF _module = 'clinical' THEN
    SELECT count(*) INTO v_n FROM public.clinical_notes n
     WHERE COALESCE(n.is_deleted, false) = false
       AND n.patient_id IN (SELECT id FROM public.org_project_ids(_org));
  ELSIF _module = 'knowledge' THEN
    SELECT count(*) INTO v_n FROM public.kb_documents d WHERE d.org_id = _org;
  ELSIF _module = 'tools' THEN
    SELECT count(*) INTO v_n FROM public.tools t
     WHERE t.org_id = _org AND COALESCE(t.is_deleted, false) = false;
  ELSIF _module = 'finance' THEN
    SELECT (SELECT count(*) FROM public.fee_schedules f WHERE f.org_id = _org AND COALESCE(f.is_active, true))
         + (SELECT count(*) FROM public.party_finance_terms p WHERE p.org_id = _org AND COALESCE(p.is_active, true))
      INTO v_n;
  ELSIF _module = 'crm' THEN
    SELECT count(*) INTO v_n FROM public.settings_entities e
     WHERE e.org_id = _org AND COALESCE(e.is_deleted, false) = false;
  ELSE
    v_n := 0;
  END IF;

  RETURN COALESCE(v_n, 0);
END;
$function$;