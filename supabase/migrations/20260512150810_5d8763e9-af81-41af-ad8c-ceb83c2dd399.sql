
-- 1. app_settings table
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "app_settings readable by authenticated"
  ON public.app_settings FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "app_settings admin write"
  ON public.app_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.app_settings (key, value)
VALUES ('global', jsonb_build_object(
  'base_currency', 'USD',
  'default_fx', jsonb_build_object(
    'USD', 1,
    'INR', 0.012,
    'EUR', 1.08,
    'GBP', 1.27,
    'AED', 0.27,
    'SGD', 0.74,
    'AUD', 0.66,
    'CAD', 0.73,
    'JPY', 0.0067
  )
))
ON CONFLICT (key) DO NOTHING;

-- 2. invoices: amount_base + defaults + freeze trigger
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS amount_base numeric;

ALTER TABLE public.invoices
  ALTER COLUMN currency_local SET DEFAULT 'USD',
  ALTER COLUMN exchange_rate SET DEFAULT 1;

-- Backfill: treat existing amount_usd as already-USD (Option 2 from plan)
UPDATE public.invoices
   SET amount_base = COALESCE(amount_base, amount_usd),
       exchange_rate = COALESCE(exchange_rate, 1),
       currency_local = COALESCE(currency_local, 'USD')
 WHERE amount_base IS NULL;

CREATE OR REPLACE FUNCTION public.invoices_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.currency_local IS NULL THEN
    NEW.currency_local := 'USD';
  END IF;
  IF NEW.currency_local = 'USD' THEN
    NEW.exchange_rate := 1;
  ELSIF NEW.exchange_rate IS NULL OR NEW.exchange_rate <= 0 THEN
    NEW.exchange_rate := 1;
  END IF;
  -- amount_usd column actually stores the local-currency total; compute USD snapshot.
  NEW.amount_base := COALESCE(NEW.amount_usd, 0) * NEW.exchange_rate;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_freeze_fx ON public.invoices;
CREATE TRIGGER trg_invoices_freeze_fx
BEFORE INSERT OR UPDATE OF amount_usd, exchange_rate, currency_local ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.invoices_freeze_fx();

-- 3. receipts: inherit FX from invoice
ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS currency_local text,
  ADD COLUMN IF NOT EXISTS fx_rate numeric,
  ADD COLUMN IF NOT EXISTS amount_base numeric;

UPDATE public.receipts r
   SET currency_local = COALESCE(r.currency_local, i.currency_local, 'USD'),
       fx_rate        = COALESCE(r.fx_rate, i.exchange_rate, 1),
       amount_base    = COALESCE(r.amount_base, r.amount * COALESCE(i.exchange_rate, 1))
  FROM public.invoices i
 WHERE r.invoice_id = i.id
   AND (r.amount_base IS NULL OR r.currency_local IS NULL);

CREATE OR REPLACE FUNCTION public.receipts_inherit_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  inv_currency text;
  inv_rate     numeric;
BEGIN
  SELECT currency_local, exchange_rate
    INTO inv_currency, inv_rate
    FROM public.invoices
   WHERE id = NEW.invoice_id;

  NEW.currency_local := COALESCE(inv_currency, 'USD');
  NEW.fx_rate        := COALESCE(inv_rate, 1);
  NEW.amount_base    := COALESCE(NEW.amount, 0) * NEW.fx_rate;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_receipts_inherit_fx ON public.receipts;
CREATE TRIGGER trg_receipts_inherit_fx
BEFORE INSERT OR UPDATE OF amount, invoice_id ON public.receipts
FOR EACH ROW EXECUTE FUNCTION public.receipts_inherit_fx();

-- 4. expenses: amount_base + USD defaults + freeze trigger
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS amount_base numeric;

ALTER TABLE public.expenses
  ALTER COLUMN currency SET DEFAULT 'USD',
  ALTER COLUMN base_currency SET DEFAULT 'USD',
  ALTER COLUMN fx_rate SET DEFAULT 1;

-- Backfill: amount column was previously stored already in base_currency; preserve that.
UPDATE public.expenses
   SET amount_base = COALESCE(amount_base, amount),
       fx_rate = COALESCE(fx_rate, 1),
       currency = COALESCE(currency, base_currency, 'USD'),
       base_currency = COALESCE(base_currency, 'USD')
 WHERE amount_base IS NULL;

CREATE OR REPLACE FUNCTION public.expenses_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.currency IS NULL THEN NEW.currency := 'USD'; END IF;
  IF NEW.base_currency IS NULL THEN NEW.base_currency := 'USD'; END IF;
  IF NEW.currency = NEW.base_currency THEN
    NEW.fx_rate := 1;
  ELSIF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 THEN
    NEW.fx_rate := 1;
  END IF;
  -- amount column stores local-currency total going forward
  NEW.amount_base := COALESCE(NEW.amount, 0) * NEW.fx_rate;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_freeze_fx ON public.expenses;
CREATE TRIGGER trg_expenses_freeze_fx
BEFORE INSERT OR UPDATE OF amount, fx_rate, currency, base_currency ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.expenses_freeze_fx();

-- 5. presets: currency
ALTER TABLE public.presets
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';
