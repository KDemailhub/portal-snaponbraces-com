CREATE OR REPLACE FUNCTION public.settings_entities_org_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_org uuid; v_n int;
BEGIN
  -- Trusted backend (service identity) only: never an anonymous visitor.
  IF auth.uid() IS NULL AND COALESCE(current_setting('request.jwt.claims', true)::jsonb->>'role','') = 'service_role' THEN
    IF TG_OP = 'INSERT' AND NEW.org_id IS NULL THEN
      RAISE EXCEPTION 'Backend-created records must name their organisation.';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.org_id IS DISTINCT FROM OLD.org_id THEN
      RAISE EXCEPTION 'A record cannot be moved to another organisation.';
    END IF;
    RETURN NEW;
  END IF;
  IF COALESCE(public.has_role(auth.uid(), 'admin'), false) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT eu.org_id INTO v_org FROM public.entity_users eu
     WHERE eu.user_id = auth.uid() AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
       AND COALESCE(public.org_lead_of(auth.uid(), eu.org_id), false)
     ORDER BY eu.is_primary DESC, eu.created_at LIMIT 1;
    IF v_org IS NULL THEN
      RAISE EXCEPTION 'Only a platform admin or an organisation owner/admin may create records.';
    END IF;
    SELECT count(DISTINCT eu.org_id) INTO v_n FROM public.entity_users eu
     WHERE eu.user_id = auth.uid() AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
       AND COALESCE(public.org_lead_of(auth.uid(), eu.org_id), false);
    IF v_n > 1 AND NEW.org_id IS NOT NULL THEN
      IF NOT COALESCE(public.org_lead_of(auth.uid(), NEW.org_id), false) THEN
        RAISE EXCEPTION 'You may only create records in an organisation you lead.';
      END IF;
      RETURN NEW;
    END IF;
    NEW.org_id := v_org;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.org_id IS DISTINCT FROM OLD.org_id THEN
      RAISE EXCEPTION 'A record cannot be moved to another organisation.';
    END IF;
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted THEN
      RAISE EXCEPTION 'Only a platform admin may delete or restore a record.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END $function$;