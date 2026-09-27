CREATE OR REPLACE FUNCTION public.expenses_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.currency IS NULL THEN NEW.currency := 'USD'; END IF;
  IF NEW.base_currency IS NULL THEN NEW.base_currency := 'USD'; END IF;
  IF NEW.fx_captured_at IS NULL THEN NEW.fx_captured_at := now(); END IF;

  IF NEW.currency = NEW.base_currency THEN
    NEW.fx_rate := 1;
    NEW.fx_source := COALESCE(NEW.fx_source, 'base currency');
    NEW.amount_base := COALESCE(NEW.amount, 0);
    RETURN NEW;
  END IF;

  IF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 OR NEW.fx_rate = 1 THEN
    RAISE EXCEPTION 'Expense in % against base % needs an exchange rate (1 % = N %); refusing to record it at 1:1',
      NEW.currency, NEW.base_currency, NEW.base_currency, NEW.currency
      USING ERRCODE = '22023';
  END IF;

  NEW.fx_source := COALESCE(NEW.fx_source, 'stored rate');
  NEW.amount_base := ROUND((COALESCE(NEW.amount, 0) / NEW.fx_rate)::numeric, 2);
  RETURN NEW;
END;
$function$;