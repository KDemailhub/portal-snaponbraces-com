CREATE OR REPLACE FUNCTION public.invoices_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.currency_local IS NULL THEN NEW.currency_local := 'USD'; END IF;
  IF NEW.fx_captured_at IS NULL THEN NEW.fx_captured_at := now(); END IF;

  IF NEW.currency_local = 'USD' THEN
    NEW.exchange_rate := 1;
    NEW.fx_source := NULL;
    NEW.amount_base := COALESCE(NEW.amount_usd, 0);
    RETURN NEW;
  END IF;

  IF (TG_OP = 'INSERT' OR NEW.currency_local IS DISTINCT FROM OLD.currency_local
      OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate)
     AND (NEW.exchange_rate IS NULL OR NEW.exchange_rate <= 0 OR NEW.exchange_rate = 1) THEN
    RAISE EXCEPTION 'Invoice in % needs an exchange rate (1 USD = N %); refusing to record it at 1:1',
      NEW.currency_local, NEW.currency_local USING ERRCODE = '22023';
  END IF;

  NEW.fx_source := COALESCE(NEW.fx_source, 'stored rate');
  IF NEW.exchange_rate IS NULL OR NEW.exchange_rate <= 0 THEN
    NEW.amount_base := COALESCE(NEW.amount_usd, 0);
  ELSE
    NEW.amount_base := ROUND((COALESCE(NEW.amount_usd, 0) / NEW.exchange_rate)::numeric, 2);
  END IF;
  RETURN NEW;
END;
$function$;