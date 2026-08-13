CREATE OR REPLACE FUNCTION public.identity_resolve_review(_queue_id uuid, _entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q record; ent record; run uuid := gen_random_uuid();
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admin only'; END IF;
  SELECT * INTO q FROM public.identity_review_queue WHERE id = _queue_id;
  IF q IS NULL THEN RAISE EXCEPTION 'review item not found'; END IF;
  SELECT * INTO ent FROM public.settings_entities WHERE id = _entity_id;
  IF ent IS NULL THEN RAISE EXCEPTION 'record not found'; END IF;
  IF ent.entity_type IS DISTINCT FROM q.kind THEN
    RAISE EXCEPTION 'cannot link a % record to a % field', ent.entity_type, q.kind;
  END IF;

  IF q.source_table = 'patients' THEN
    IF q.field = 'clinic_id' THEN
      UPDATE patients SET clinic_id = _entity_id, clinic_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'doctor_id' THEN
      UPDATE patients SET doctor_id = _entity_id, doctor_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'lab_id' THEN
      UPDATE patients SET lab_id = _entity_id, lab_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'company_id' THEN
      UPDATE patients SET company_id = _entity_id, company_name = ent.entity_name WHERE id = q.source_id;
    END IF;
  ELSIF q.source_table = 'case_requests' AND q.field = 'clinic_id' THEN
    UPDATE case_requests SET clinic_id = _entity_id, clinic_name = ent.entity_name WHERE id = q.source_id;
  ELSIF q.source_table = 'appointments' AND q.field = 'doctor_entity_id' THEN
    UPDATE appointments SET doctor_entity_id = _entity_id, provider_name = ent.entity_name WHERE id = q.source_id;
  ELSIF q.source_table = 'procedure_records' AND q.field = 'performed_by_entity_id' THEN
    UPDATE procedure_records SET performed_by_entity_id = _entity_id WHERE id = q.source_id;
  ELSE
    RAISE EXCEPTION 'unsupported review target %.%', q.source_table, q.field;
  END IF;

  INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
  VALUES (run, q.source_table, q.source_id, q.field, NULL, _entity_id, 'manual_review');

  UPDATE public.identity_review_queue
     SET status = 'resolved', resolved_entity_id = _entity_id, resolved_by = auth.uid(), resolved_at = now()
   WHERE id = _queue_id;
END $function$;