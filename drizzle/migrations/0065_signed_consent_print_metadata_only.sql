CREATE OR REPLACE FUNCTION public.guard_signed_patient_consent() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $fn$
BEGIN
 IF TG_OP='UPDATE' AND OLD.status='signed' AND (to_jsonb(NEW)-ARRAY['printed_at','printed_by','updated_at','body_html_snapshot']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['printed_at','printed_by','updated_at','body_html_snapshot']) THEN RAISE EXCEPTION 'Signed consent content is immutable'; END IF;
 IF TG_OP='UPDATE' AND OLD.status='signed' AND NEW.body_html_snapshot IS DISTINCT FROM OLD.body_html_snapshot AND NEW.body_html_snapshot IS DISTINCT FROM coalesce(nullif(OLD.editable_html,''),OLD.generated_html) THEN RAISE EXCEPTION 'Signed print snapshot must match signed content'; END IF;
 IF NEW.status='signed' AND NOT EXISTS(SELECT 1 FROM public.signed_consents WHERE consent_id=NEW.id AND patient_id=NEW.patient_id) THEN RAISE EXCEPTION 'A persisted signature is required'; END IF;
 RETURN NEW;
END $fn$;