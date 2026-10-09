CREATE OR REPLACE FUNCTION public.auto_deduct_inventory_on_procedure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE bom jsonb; line jsonb; v_master uuid; v_target uuid; v_qty numeric; v_org uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.preset_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE procedure_record_id = NEW.id) THEN RETURN NEW; END IF;
  SELECT (mappings->'bom') INTO bom FROM public.presets WHERE id = NEW.preset_id;
  IF bom IS NULL OR jsonb_typeof(bom) <> 'array' OR jsonb_array_length(bom) = 0 THEN RETURN NEW; END IF;
  SELECT se.org_id INTO v_org FROM public.patients p JOIN public.settings_entities se ON se.id = p.clinic_id WHERE p.id = NEW.patient_id;
  -- Clinic procedures never consume central lab stock. No clinic stockroom => skip and flag.
  IF v_org IS NULL THEN
    BEGIN
      PERFORM public.emit_event('inventory.stock_skipped_no_clinic','procedure_record', NEW.id, NEW.patient_id,
        jsonb_build_object('procedure_name', NEW.procedure_name, 'reason', 'Project has no linked clinic; stock not deducted'), NULL);
    EXCEPTION WHEN OTHERS THEN NULL; END;
    RETURN NEW;
  END IF;
  FOR line IN SELECT * FROM jsonb_array_elements(bom) LOOP
    BEGIN
      v_master := NULLIF(line->>'inventory_item_id','')::uuid;
      v_qty := COALESCE((line->>'qty')::numeric, 0);
    EXCEPTION WHEN OTHERS THEN CONTINUE; END;
    IF v_master IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;
    SELECT id INTO v_target FROM public.inventory_items
     WHERE org_id = v_org AND (master_item_id = v_master OR id = v_master) AND is_deleted IS NOT TRUE LIMIT 1;
    IF v_target IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by, procedure_record_id)
    VALUES (v_target, v_qty, 'consume', 'Auto-deducted on procedure complete (' || COALESCE(NEW.procedure_name,'') || ')',
            NEW.completed_by, NEW.id);
    UPDATE public.inventory_items SET current_stock = COALESCE(current_stock,0) - v_qty WHERE id = v_target;
  END LOOP;
  RETURN NEW;
END; $function$;

-- Blank names never erase an existing link; only a non-blank name change re-resolves.
CREATE OR REPLACE FUNCTION public.sync_patient_identity_links() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NULLIF(btrim(NEW.clinic_name),'') IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.clinic_name IS DISTINCT FROM OLD.clinic_name) THEN
    NEW.clinic_id := public.resolve_entity_id('clinic', NEW.clinic_name);
  END IF;
  IF NULLIF(btrim(NEW.doctor_name),'') IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.doctor_name IS DISTINCT FROM OLD.doctor_name) THEN
    NEW.doctor_id := public.resolve_entity_id('doctor', NEW.doctor_name);
  END IF;
  IF NULLIF(btrim(NEW.lab_name),'') IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.lab_name IS DISTINCT FROM OLD.lab_name) THEN
    NEW.lab_id := public.resolve_entity_id('lab', NEW.lab_name);
  END IF;
  IF NULLIF(btrim(NEW.company_name),'') IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.company_name IS DISTINCT FROM OLD.company_name) THEN
    NEW.company_id := public.resolve_entity_id('company', NEW.company_name);
  END IF;
  RETURN NEW;
END $function$;