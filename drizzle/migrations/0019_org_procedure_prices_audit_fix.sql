CREATE OR REPLACE FUNCTION public.org_procedure_prices_touch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  NEW.currency := upper(NEW.currency);
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO public.audit_logs(user_id, action, target_type, target_id, target_name, details, old_value, new_value)
    VALUES (auth.uid(), CASE WHEN TG_OP='INSERT' THEN 'org_price_set' ELSE 'org_price_changed' END,
            'org_procedure_price', NEW.id::text,
            (SELECT name FROM public.presets WHERE id = NEW.preset_id),
            'Organisation ' || NEW.org_id::text,
            CASE WHEN TG_OP='UPDATE' THEN OLD.unit_price::text || ' ' || OLD.currency END,
            NEW.unit_price::text || ' ' || NEW.currency);
  END IF;
  RETURN NEW;
END $$;