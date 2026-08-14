-- 1. emit_event: client-callable again, but the actor is always the signed-in user
--    (the function already ignores any caller-supplied actor) and the event type
--    must be a non-empty key.
CREATE OR REPLACE FUNCTION public.emit_event(_event_type text, _aggregate_type text, _aggregate_id uuid, _patient_id uuid DEFAULT NULL::uuid, _payload jsonb DEFAULT '{}'::jsonb, _caused_by uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _new_id uuid;
  _depth integer := 0;
  _actor uuid := auth.uid();
  _actor_type text := CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF _event_type IS NULL OR btrim(_event_type) = '' THEN
    RAISE WARNING 'emit_event: empty event type';
    RETURN NULL;
  END IF;

  IF _caused_by IS NOT NULL THEN
    SELECT depth + 1 INTO _depth FROM public.domain_events WHERE id = _caused_by;
    IF _depth IS NULL THEN _depth := 0; END IF;
    IF _depth > 5 THEN
      RAISE WARNING 'emit_event: max chain depth exceeded for %', _event_type;
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.domain_events (
    event_type, aggregate_type, aggregate_id, patient_id,
    payload, caused_by_event_id, depth, actor_id, actor_type,
    next_attempt_at
  ) VALUES (
    _event_type, _aggregate_type, _aggregate_id, _patient_id,
    COALESCE(_payload, '{}'::jsonb), _caused_by, _depth, _actor, _actor_type,
    now()
  )
  RETURNING id INTO _new_id;

  RETURN _new_id;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'emit_event failed for %: %', _event_type, SQLERRM;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.emit_event(text, text, uuid, uuid, jsonb, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.emit_event(text, text, uuid, uuid, jsonb, uuid) TO authenticated, service_role;

-- 2. Missing foreign keys (verified zero orphan values before applying).
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL,
  ADD CONSTRAINT invoices_phase_id_fkey FOREIGN KEY (phase_id) REFERENCES public.phases(id) ON DELETE SET NULL,
  ADD CONSTRAINT invoices_case_request_id_fkey FOREIGN KEY (case_request_id) REFERENCES public.case_requests(id) ON DELETE SET NULL;

ALTER TABLE public.appointments            ADD CONSTRAINT appointments_patient_id_fkey            FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.case_requests           ADD CONSTRAINT case_requests_patient_id_fkey           FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL;
ALTER TABLE public.clinical_findings       ADD CONSTRAINT clinical_findings_patient_id_fkey       FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.clinical_notes          ADD CONSTRAINT clinical_notes_patient_id_fkey          FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.dental_history          ADD CONSTRAINT dental_history_patient_id_fkey          FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.medical_history         ADD CONSTRAINT medical_history_patient_id_fkey         FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.expenses                ADD CONSTRAINT expenses_patient_id_fkey                FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL;
ALTER TABLE public.journeys                ADD CONSTRAINT journeys_patient_id_fkey                FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.patient_consents        ADD CONSTRAINT patient_consents_patient_id_fkey        FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.procedure_records       ADD CONSTRAINT procedure_records_patient_id_fkey       FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.procedure_records       ADD CONSTRAINT procedure_records_invoice_id_fkey       FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE SET NULL;
ALTER TABLE public.treatment_plan_options  ADD CONSTRAINT treatment_plan_options_patient_id_fkey  FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.visits                  ADD CONSTRAINT visits_patient_id_fkey                  FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.aligner_progress_photos ADD CONSTRAINT aligner_progress_photos_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE public.credit_lots             ADD CONSTRAINT credit_lots_patient_id_fkey             FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL;
ALTER TABLE public.contribution_claims     ADD CONSTRAINT contribution_claims_patient_id_fkey     FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL;

-- 3. Retire the temporary gate probe.
DROP FUNCTION IF EXISTS public.step4_gate_probe(uuid, text, text);
DROP FUNCTION IF EXISTS public.step4_gate_probe();
