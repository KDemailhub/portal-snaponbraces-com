CREATE OR REPLACE FUNCTION public.dispatch_charge_selftest()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 fixture public.production_jobs%ROWTYPE;
 job_id uuid;
 before_count integer;
 after_count integer;
 scenario text;
 outcomes jsonb := '[]'::jsonb;
 ok boolean;
 err text;
BEGIN
 SELECT * INTO fixture FROM public.production_jobs WHERE id='119b60db-5487-4a93-afd7-175ea9fca16b';
 IF fixture.id IS NULL THEN RAISE EXCEPTION 'Retained readiness fixture missing'; END IF;
 FOREACH scenario IN ARRAY ARRAY['converted_case_not_rebilled','standalone_job_not_zero_billed'] LOOP
   ok := false; err := NULL;
   BEGIN
     SELECT count(*) INTO before_count FROM public.invoices WHERE patient_id=fixture.patient_id;
     INSERT INTO public.production_jobs(patient_id,case_request_id,phase_id,created_by,job_type,status,current_stage,notes)
     VALUES(fixture.patient_id,CASE WHEN scenario='converted_case_not_rebilled' THEN fixture.case_request_id ELSE NULL END,fixture.phase_id,fixture.created_by,'other','in_progress','ready','ZZ rolled-back dispatch billing probe') RETURNING id INTO job_id;
     UPDATE public.production_jobs SET current_stage='dispatched',status='completed' WHERE id=job_id;
     SELECT count(*) INTO after_count FROM public.invoices WHERE patient_id=fixture.patient_id;
     ok := after_count=before_count;
     IF NOT ok THEN err := format('Dispatch inserted %s extra invoice(s)',after_count-before_count); END IF;
     RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='rollback probe';
   EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
   WHEN OTHERS THEN ok := false; err := SQLERRM;
   END;
   outcomes := outcomes || jsonb_build_array(jsonb_build_object('rule',scenario,'passed',ok,'error',err,'rolled_back',true));
 END LOOP;
 RETURN outcomes;
END $$;
REVOKE ALL ON FUNCTION public.dispatch_charge_selftest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_charge_selftest() TO service_role;
COMMENT ON FUNCTION public.dispatch_charge_selftest() IS 'Privileged readiness regression probe; all fixture writes roll back inside subtransactions.';