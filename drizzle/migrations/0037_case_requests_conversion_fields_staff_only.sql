CREATE OR REPLACE FUNCTION public.case_requests_guard_conversion_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.converted_at IS DISTINCT FROM OLD.converted_at OR NEW.patient_id IS DISTINCT FROM OLD.patient_id)
     AND NOT (public.has_role(auth.uid(), 'admin') OR public.can_author_plans(auth.uid()) IS TRUE) THEN
    RAISE EXCEPTION 'conversion_staff_only' USING ERRCODE = '42501',
      HINT = 'Only lab staff may convert a case request or link it to a project.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_case_requests_guard_conversion_fields ON public.case_requests;
CREATE TRIGGER trg_case_requests_guard_conversion_fields
BEFORE UPDATE ON public.case_requests
FOR EACH ROW EXECUTE FUNCTION public.case_requests_guard_conversion_fields();