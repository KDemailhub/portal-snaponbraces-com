-- Platform administrators already have explicit access on every other
-- patient-scoped path (patients RLS, set_share_token_pin). These four
-- functions checked attachment only, so an admin was refused.

CREATE OR REPLACE FUNCTION public.set_patient_portal_pin(_patient_id uuid, _pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.has_role(auth.uid(), 'admin')
             OR public.can_access_patient(auth.uid(), _patient_id)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _pin IS NULL OR length(trim(_pin)) = 0 THEN
    UPDATE public.patients
       SET share_token_pin_hash = NULL, share_token_pin_set_at = NULL
     WHERE id = _patient_id;
  ELSIF length(_pin) < 4 OR length(_pin) > 12 THEN
    RAISE EXCEPTION 'pin must be 4-12 chars';
  ELSE
    UPDATE public.patients
       SET share_token_pin_hash = public.hash_portal_pin(_patient_id, _pin),
           share_token_pin_set_at = now()
     WHERE id = _patient_id;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.issue_capture_token(_patient_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  existing TEXT;
  new_token TEXT;
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.has_role(auth.uid(), 'admin')
             OR public.can_access_patient(auth.uid(), _patient_id)) THEN
    RAISE EXCEPTION 'access denied';
  END IF;

  SELECT token INTO existing FROM public.patient_capture_tokens
  WHERE patient_id = _patient_id AND revoked_at IS NULL LIMIT 1;
  IF existing IS NOT NULL THEN
    RETURN existing;
  END IF;

  new_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  new_token := substr(new_token, 1, 24);

  INSERT INTO public.patient_capture_tokens(patient_id, token, created_by)
  VALUES (_patient_id, new_token, auth.uid());

  RETURN new_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.unbilled_procedures_register(_patient_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(procedure_id uuid, patient_id uuid, patient_name text, procedure_name text, procedure_code text, fee numeric, completed_at timestamp with time zone, age_days integer, provider_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT pr.id,
         pr.patient_id,
         COALESCE(p.patient_name, '(unknown)')::text,
         pr.procedure_name,
         pr.procedure_code,
         COALESCE(pr.fee, 0),
         COALESCE(pr.completed_at, pr.created_at),
         GREATEST(0, EXTRACT(DAY FROM (now() - COALESCE(pr.completed_at, pr.created_at)))::integer),
         pr.provider_id
    FROM public.procedure_records pr
    JOIN public.patients p ON p.id = pr.patient_id
   WHERE COALESCE(pr.is_deleted, false) = false
     AND p.archived_at IS NULL
     AND lower(COALESCE(pr.status, '')) = 'completed'
     AND pr.invoice_id IS NULL
     AND COALESCE(pr.billing_status, 'unbilled') <> 'billed'
     AND (_patient_id IS NULL OR pr.patient_id = _patient_id)
     AND (public.has_role(auth.uid(), 'admin')
          OR public.can_access_patient(auth.uid(), pr.patient_id))
   ORDER BY COALESCE(pr.completed_at, pr.created_at) ASC
$function$;

CREATE OR REPLACE FUNCTION public.unquoted_plan_options_register(_patient_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(option_id uuid, patient_id uuid, patient_name text, option_name text, option_status text, total_estimate numeric, plan_id uuid, plan_name text, created_at timestamp with time zone, age_days integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT o.id,
         o.patient_id,
         COALESCE(p.patient_name, '(unknown)')::text,
         o.option_name,
         COALESCE(o.status, 'proposed')::text,
         COALESCE(o.total_estimate, 0),
         pl.id,
         pl.plan_name,
         o.created_at,
         GREATEST(0, EXTRACT(DAY FROM (now() - o.created_at))::integer)
    FROM public.treatment_plan_options o
    JOIN public.patients p ON p.id = o.patient_id
    LEFT JOIN LATERAL (
      SELECT tp.id, tp.plan_name
        FROM public.treatment_plans tp
        JOIN public.phases ph ON ph.id = tp.phase_id
       WHERE ph.patient_id = o.patient_id
         AND COALESCE(tp.is_deleted, false) = false
         AND lower(COALESCE(tp.status, '')) = 'published'
       ORDER BY tp.updated_at DESC
       LIMIT 1
    ) pl ON true
   WHERE COALESCE(o.is_deleted, false) = false
     AND p.archived_at IS NULL
     AND lower(COALESCE(o.status, 'proposed')) IN ('finalized', 'executed')
     AND pl.id IS NOT NULL
     AND (_patient_id IS NULL OR o.patient_id = _patient_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.invoices i
        WHERE i.plan_option_id = o.id
          AND lower(COALESCE(i.type, 'standard')) = 'estimate'
          AND COALESCE(i.is_deleted, false) = false
     )
     AND (public.has_role(auth.uid(), 'admin')
          OR public.can_access_patient(auth.uid(), o.patient_id))
   ORDER BY o.created_at ASC
$function$;
